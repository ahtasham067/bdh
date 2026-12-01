'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Plus, Trash2 } from 'lucide-react';
import { AdminMessage, AdminShell, AdminTitle, allows, useAdminIdentity } from '@/components/ink/admin';
import { inkButton } from '@/components/ink/button';
import { DeliverySlotPicker } from '@/components/ink/delivery-slots';
import { Field, NativeSelect } from '@/components/ink/form';
import { SearchIcon } from '@/components/ink/icons';
import { Notice } from '@/components/ink/notice';
import { CityPicker } from '@/components/ink/city-picker';
import { DeliveryTypePicker } from '@/components/ink/delivery-type-picker';
import { InkOptionsDialog } from '@/components/ink/options-dialog';
import { OrderInstructionsField } from '@/components/ink/order-instructions-field';
import { InkPill } from '@/components/ink/pill';
import type { InkProduct } from '@/components/ink/product-card';
import { QuantityStepper } from '@/components/ink/quantity-stepper';
import { RoundingRow } from '@/components/ink/rounding-row';
import { useCartQuote } from '@/hooks/use-cart-quote';
import { useOrdering } from '@/hooks/use-ordering';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { useDeliveryCities } from '@/hooks/use-delivery-cities';
import { billFor, itemsSubtotal } from '@/lib/bill';
import { formatCurrency } from '@/lib/currency';
import { extraDiscountProblem, parseExtraDiscount, priceAfterExtraDiscount, type ExtraDiscountType } from '@/lib/extra-discount';
import { minimumOrderShortfall } from '@/lib/minimum-order';
import { sumMoney } from '@/lib/money';
import { parseOrderInstructions } from '@/lib/order-instructions';
import { closedMessage } from '@/lib/delivery-slots';
import { authFetch } from '@/lib/client/auth-session';
import { type CartItem, type CartLine, isSameLine, lineKey, lineTitle, orderItem } from '@/lib/client/cart';
import type { DeliveryType } from '@/lib/delivery-type';
import { CITY_MESSAGES, listedCity } from '@/lib/delivery-cities';
import { errorMessage, responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { cartItemFor, listingPrice, listingUnitText, needsChoice, offersOf, variantsOf } from '@/lib/client/purchase';

const LOAD_PRODUCTS = { action: 'load the products' };
const CREATE_ORDER = { action: 'create this order' };

interface Product extends InkProduct {
  status?: 'published' | 'draft';
}

/** "₨20", "From ₨45", "₨170 / pack of 10" */
function priceText(product: Product): string {
  const display = listingPrice(product);
  return `${display.from ? 'From ' : ''}${formatCurrency(display.price)}${listingUnitText(display)}`;
}

/** Pieces in stock (a product with sizes: its active sizes'); null when stock isn't tracked. */
function stockText(product: Product): string {
  if (product.trackStockQuantity === false) return 'Stock not tracked';
  const pieces = variantsOf(product).reduce((sum, variant) => sum + variant.stock, 0);
  return `${pieces} ${pieces === 1 ? 'piece' : 'pieces'} in stock`;
}

export default function AdminManualOrderPage() {
  const router = useRouter();
  const admin = useAdminIdentity();
  // Extra discounts belong to the Discounts section; the order page to Orders (lib/admin-permissions.ts).
  const givesDiscounts = allows(admin, 'discount.update');
  const seesOrders = allows(admin, 'order.show');
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  // Each line's extra discount (staff only, on top of the product's own), by line key; empty: none.
  const [extras, setExtras] = useState<Record<string, { type: ExtraDiscountType; value: string }>>({});
  const [choosing, setChoosing] = useState<Product | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [productsError, setProductsError] = useState('');
  const [success, setSuccess] = useState('');
  // The shop's city list (Leopards' cities); with none listed, delivery isn't available: pickup only.
  const { cities, loaded: citiesLoaded } = useDeliveryCities();
  const deliveryUnavailable = citiesLoaded && cities.length === 0;
  // Delivered by courier (priced by the city and the parcel's weight) or picked up from the shop.
  const [chosenType, setDeliveryType] = useState<DeliveryType>('delivery');
  const deliveryType: DeliveryType = deliveryUnavailable ? 'pickup' : chosenType;
  const pickup = deliveryType === 'pickup';
  const settings = useStoreSettings();
  const [formData, setFormData] = useState({ name: '', email: '', phone: '', address: '', city: '' });
  const city = listedCity(formData.city, cities)?.name ?? '';
  // What the server charges for these items now, with each line's stock and problems, and the delivery.
  const { quote } = useCartQuote(cart, { deliveryType, city: pickup ? null : city || null });
  // Staff who may change orders can set the delivery charge themselves (any amount, 0 too).
  const setsCharges = allows(admin, 'order.update');
  const [ownCharge, setOwnCharge] = useState(false);
  const [chargeText, setChargeText] = useState('');
  const typedCharge = /^\d{1,6}(\.\d{1,2})?$/.test(chargeText.trim()) ? Number(chargeText.trim()) : null;
  const override = setsCharges && ownCharge ? typedCharge : null;

  // The customer's instructions, if they gave any on the phone.
  const [instructions, setInstructions] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cod');
  const [pickedSlot, setDeliverySlot] = useState('');
  const [slotTouched, setSlotTouched] = useState(false);
  // The delivery times on offer (the shop's clock, asked again every minute); a chosen one that closes
  // meanwhile counts as none chosen.
  const { status: ordering } = useOrdering({ fresh: true, pollMs: 60_000 });
  const availableSlots = ordering?.options ?? [];
  const deliverySlot = ordering && !availableSlots.some((slot) => slot.id === pickedSlot) ? '' : pickedSlot;

  useEffect(() => {
    (async () => {
      try {
        // Hidden (draft) products can't be ordered.
        const response = await authFetch('admin', '/api/products?perPage=1000&include_sizes=true&status=published');
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_PRODUCTS));
        const data = await response.json();
        setAllProducts(Array.isArray(data.products) ? data.products : []);
      } catch (failure) {
        setProductsError(thrownErrorMessage(failure, LOAD_PRODUCTS));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const term = searchTerm.trim().toLowerCase();
  const products = term
    ? allProducts.filter((product) => product.name.toLowerCase().includes(term) || (product.category ?? '').toLowerCase().includes(term))
    : allProducts;

  const addItem = (item: CartItem, quantity: number) =>
    setCart((current) => {
      const index = current.findIndex((line) => isSameLine(line, item));
      if (index < 0) return [...current, { ...item, quantity }];
      return current.map((line, i) => (i === index ? { ...line, quantity: line.quantity + quantity } : line));
    });

  const handleAdd = (product: Product) => {
    setError('');
    if (needsChoice(product)) {
      setChoosing(product);
      return;
    }
    const [variant] = variantsOf(product);
    const offer = variant ? offersOf(variant)[0] : undefined;
    if (variant && offer) addItem(cartItemFor(product, variant, offer, null), 1);
  };

  /** The fewest units of a line: the bulk minimum for bulk pieces, else 1. */
  const leastOf = (line: CartLine) => (line.purchase === 'bulk' ? Number(line.bulkMin) || 1 : 1);
  const setQuantity = (line: CartLine, quantity: number) =>
    setCart((current) => current.map((entry) => (isSameLine(entry, line) ? { ...entry, quantity: Math.max(leastOf(entry), quantity) } : entry)));

  const removeLine = (line: CartLine) => setCart((current) => current.filter((entry) => !isSameLine(entry, line)));

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSlotTouched(true);

    if (cart.length === 0) {
      setError('Please add at least one product to the order.');
      return;
    }
    if (!formData.name || !formData.phone || !deliverySlot) {
      setError("Please fill in the customer's name and phone number, and choose a delivery time slot.");
      return;
    }
    if (!pickup && (!city || !formData.address.trim())) {
      setError("Please choose the customer's city from the list and enter the delivery address.");
      return;
    }
    if (setsCharges && ownCharge && typedCharge === null) {
      setError('Enter the delivery charge in rupees, 0 or more, with at most 2 decimals.');
      return;
    }
    if (quote && !quote.ok) {
      setError('Some items in this order need attention: please see the messages in the order summary.');
      return;
    }
    const note = parseOrderInstructions(instructions);
    if (note.error) {
      setError(note.error);
      return;
    }
    const discountProblems = priced.filter((entry) => entry.problem).map((entry) => `${lineTitle(entry.line)}: ${entry.problem}.`);
    if (discountProblems.length > 0) {
      setError(discountProblems.join(' '));
      return;
    }

    setSubmitting(true);
    try {
      const response = await authFetch('admin', '/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminCreated: true,
          // The server prices every item and checks the stock again; it applies the extra discounts itself.
          items: priced.map(({ line, discount }) => ({ ...orderItem(line), ...(discount && { extraDiscount: discount }) })),
          shippingAddress: {
            name: formData.name,
            email: formData.email || `${formData.phone}@phoneorder.local`,
            phone: formData.phone,
            ...(!pickup && { address: formData.address, city }),
          },
          paymentMethod,
          deliveryType,
          deliverySlot,
          ...(note.instructions ? { instructions: note.instructions } : {}),
          subtotal: totals.subtotal,
          // Staff's own charge, or the one the page showed (the server works it out again).
          ...(override !== null ? { deliveryChargeOverride: override } : { deliveryCharges: quote?.deliveryCharges }),
          total: totals.total,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const listed = response.status === 422 && Array.isArray(data?.errors) ? data.errors.filter((entry: unknown) => typeof entry === 'string') : [];
        setError(listed.length > 1 ? listed.join(' ') : errorMessage(response.status, data, CREATE_ORDER));
        setSubmitting(false);
        return;
      }

      const orderId = typeof data?.orderId === 'string' || typeof data?.orderId === 'number' ? String(data.orderId) : null;
      setSuccess(orderId ? (seesOrders ? `Order #${orderId} created. Opening its details...` : `Order #${orderId} created.`) : 'Order created successfully!');
      setCart([]);
      setExtras({});
      setFormData({ name: '', email: '', phone: '', address: '', city: '' });
      setInstructions('');
      setDeliverySlot('');
      setSlotTouched(false);
      setOwnCharge(false);
      setChargeText('');
      if (seesOrders) setTimeout(() => router.push(orderId ? `/admin/orders/${orderId}` : '/admin/orders'), 2000);
      else setSubmitting(false);
    } catch (err) {
      setError(thrownErrorMessage(err, CREATE_ORDER));
      setSubmitting(false);
    }
  };

  // Each line at its price now (the server's quote), with its extra discount read and checked.
  const priced = cart.map((line, index) => {
    const unit = quote?.lines[index]?.unitPrice ?? Number(line.price);
    const draft = extras[lineKey(line)];
    const { discount, error } = parseExtraDiscount(draft);
    const problem = error ?? (discount ? extraDiscountProblem(discount, unit) : null);
    const valid = discount && !problem ? discount : null;
    return { line, unit, discount: valid, problem, after: priceAfterExtraDiscount(unit, valid) };
  });
  const deliveryCharges = override !== null ? override : pickup ? 0 : quote?.deliveryCharges;
  // The bill (lib/bill.ts), exactly as the server will charge it: each line after its extra discount,
  // to the paisa; only the total is rounded to a whole rupee, the difference its own line.
  const totals = billFor(
    priced.map(({ line, unit, discount }) => ({ unitPrice: unit, quantity: line.quantity, extraDiscount: discount })),
    deliveryCharges ?? null,
  );
  const subtotal = totals.subtotal;
  const extraOff = sumMoney([itemsSubtotal(priced.map(({ line, unit }) => ({ unitPrice: unit, quantity: line.quantity }))), -subtotal]);

  if (loading) {
    return (
      <AdminShell requires="order.create">
        <AdminMessage>Loading...</AdminMessage>
      </AdminShell>
    );
  }

  return (
    <AdminShell requires="order.create">
      <AdminTitle back={{ href: '/admin/orders', label: 'Back to orders' }} title="New manual order" lead="For orders taken by phone or WhatsApp." />

      {success && <Notice tone="success">{success}</Notice>}
      {/* A day off closes online ordering; staff may still enter a phone order (for a later delivery day). */}
      {ordering && !ordering.open && (
        <Notice tone="warning" title="The shop is closed today">
          Customers can&apos;t order online today: &ldquo;{closedMessage(ordering)}&rdquo; You can still enter a phone order here.
        </Notice>
      )}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Customer information</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <Field label="Full name *" htmlFor="name">
                <Input id="name" name="name" value={formData.name} onChange={handleInputChange} placeholder="Customer name" required />
              </Field>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Field label="Phone number *" htmlFor="phone">
                  <Input id="phone" name="phone" value={formData.phone} onChange={handleInputChange} placeholder="0300xxxxxxx" required />
                </Field>
                <Field label="Email (optional)" htmlFor="email">
                  <Input id="email" name="email" type="email" value={formData.email} onChange={handleInputChange} placeholder="customer@email.com" />
                </Field>
              </div>
              <OrderInstructionsField value={instructions} onChange={setInstructions} placeholder="Any special instructions from the customer?" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Delivery or pickup</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <DeliveryTypePicker
                name="manual-delivery-type"
                value={deliveryType}
                onChange={setDeliveryType}
                deliveryUnavailable={deliveryUnavailable ? `${CITY_MESSAGES.unavailable} (Store → Delivery charges → Update Leopards cities.)` : null}
                deliveryCharge={override ?? quote?.deliveryCharges}
                storeHours={settings?.storeHours}
              >
                <div className="flex flex-col gap-5 border-t border-line pt-4">
                  <Field label="City *" htmlFor="city">
                    <CityPicker
                      id="city"
                      cities={cities}
                      value={formData.city}
                      onChange={(chosen) => setFormData((previous) => ({ ...previous, city: chosen }))}
                      placeholder="Choose the customer's city"
                    />
                  </Field>
                  <Field label="Delivery address *" htmlFor="address">
                    <Input
                      id="address"
                      name="address"
                      value={formData.address}
                      onChange={handleInputChange}
                      placeholder="House #, street, area and a nearby landmark"
                    />
                  </Field>
                </div>
              </DeliveryTypePicker>
              {setsCharges && (
                <div className="flex flex-col gap-3">
                  <label className="flex cursor-pointer items-center gap-2.5 text-[15px] text-ink">
                    <input
                      id="own-charge"
                      type="checkbox"
                      checked={ownCharge}
                      onChange={(event) => setOwnCharge(event.target.checked)}
                      className="size-5 shrink-0 accent-brand"
                    />
                    Set the delivery charge myself
                  </label>
                  {ownCharge && (
                    <Field
                      label="Delivery charge (₨)"
                      htmlFor="delivery-charge-override"
                      hint={`Any amount, 0 for free delivery. Calculated: ${quote?.deliveryCharges != null ? formatCurrency(quote.deliveryCharges) : 'choose the city first'}.`}
                    >
                      <Input
                        id="delivery-charge-override"
                        inputMode="decimal"
                        value={chargeText}
                        onChange={(event) => setChargeText(event.target.value)}
                        className="max-w-[200px]"
                      />
                    </Field>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Select products</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="relative">
                <Input
                  type="text"
                  aria-label="Search products"
                  placeholder="Search products..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-11"
                />
                <SearchIcon size={20} className="pointer-events-none absolute left-[14px] top-[13px] text-ink-muted" />
              </div>

              {productsError && <Notice tone="error">{productsError}</Notice>}

              <ul className="flex max-h-96 flex-col gap-2 overflow-y-auto">
                {products.length === 0 ? (
                  <li className="py-8 text-center text-ink-muted">No products found</li>
                ) : (
                  products.map((product) => (
                    <li
                      key={product.id}
                      className="flex items-center justify-between gap-4 rounded-[8px] border border-line bg-surface p-3 transition-colors hover:bg-paper-hover"
                    >
                      <div className="min-w-0">
                        <p className="font-bold">{product.name}</p>
                        <p className="text-[14px] text-ink-muted">
                          {priceText(product)} · {stockText(product)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAdd(product)}
                        disabled={product.inStock === false}
                        aria-label={needsChoice(product) ? `Choose options for ${product.name}` : `Add ${product.name}`}
                        className={inkButton({ tone: 'outline', size: 'card', className: 'shrink-0 px-3' })}
                      >
                        <Plus size={16} aria-hidden="true" />
                        {product.inStock === false ? 'Out of stock' : needsChoice(product) ? 'Choose' : 'Add'}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-x-3 gap-y-2">
                Delivery time slot{' '}
                <span className="text-sale" aria-hidden="true">
                  *
                </span>
                {deliverySlot && <InkPill tone="green">Selected</InkPill>}
              </CardTitle>
              <p className="text-[15px] text-ink-soft">Slots update based on the current time.</p>
            </CardHeader>
            <CardContent>
              <DeliverySlotPicker
                slots={availableSlots}
                loading={ordering === null}
                value={deliverySlot}
                onChange={(slotId) => {
                  setDeliverySlot(slotId);
                  setSlotTouched(true);
                }}
                showRequired={slotTouched}
                requiredMessage="A delivery time slot is required."
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Payment method</CardTitle>
            </CardHeader>
            <CardContent>
              <RadioGroup value={paymentMethod} onValueChange={setPaymentMethod}>
                <div className="flex items-center gap-3">
                  <RadioGroupItem value="cod" id="cod" />
                  <Label htmlFor="cod" className="cursor-pointer">
                    Cash on delivery (COD)
                  </Label>
                </div>
              </RadioGroup>
            </CardContent>
          </Card>
        </div>

        <aside className="flex h-fit flex-col gap-5 rounded-card border border-line bg-surface p-6 xl:sticky xl:top-8">
          <h2 className="font-display text-[18px] font-semibold">Order summary</h2>
          {cart.length === 0 ? (
            <p className="py-8 text-center text-ink-muted">No items yet</p>
          ) : (
            <>
              <ul className="flex max-h-[420px] flex-col gap-3 overflow-y-auto">
                {cart.map((line, index) => {
                  const quoted = quote?.lines[index];
                  const price = quoted?.unitPrice ?? Number(line.price);
                  const title = lineTitle(line);
                  const available = quoted?.available ?? null;
                  const key = lineKey(line);
                  const extra = extras[key] ?? { type: 'flat' as const, value: '' };
                  const entry = priced[index];
                  const setExtra = (patch: Partial<typeof extra>) => setExtras((current) => ({ ...current, [key]: { ...extra, ...patch } }));
                  return (
                    <li key={lineKey(line)} className="flex flex-col gap-3 rounded-[8px] border border-line p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[15px] font-bold">{title}</p>
                          <p className="text-[14px] text-ink-muted">
                            {formatCurrency(price)}{' '}
                            {line.purchase === 'pack'
                              ? `per pack (${line.quantity * Number(line.packSize)} pieces)`
                              : line.purchase === 'bulk'
                                ? `each, bulk (${leastOf(line)} or more)`
                                : 'each'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeLine(line)}
                          aria-label={`Remove ${title}`}
                          className={inkButton({ tone: 'control', size: 'card', className: 'w-11 shrink-0 px-0 text-sale' })}
                        >
                          <Trash2 size={18} aria-hidden="true" />
                        </button>
                      </div>
                      <QuantityStepper
                        value={line.quantity}
                        onDecrease={() => setQuantity(line, line.quantity - 1)}
                        onIncrease={() => setQuantity(line, line.quantity + 1)}
                        decreaseLabel={`One less ${title}`}
                        increaseLabel={`One more ${title}`}
                        canDecrease={line.quantity > leastOf(line)}
                        canIncrease={available === null || line.quantity < available}
                        className="w-fit"
                      />
                      {/* Staff only: an extra discount on this line, in rupees off each unit or a percentage. */}
                      {givesDiscounts && (
                        <Field label="Extra discount (optional)" htmlFor={`extra-${index}`}>
                          <div className="flex gap-2">
                            <NativeSelect
                              aria-label={`Extra discount on ${title} as`}
                              value={extra.type}
                              onChange={(event) => setExtra({ type: event.target.value === 'percent' ? 'percent' : 'flat' })}
                              wrapperClassName="w-[110px] shrink-0"
                            >
                              <option value="flat">₨ off</option>
                              <option value="percent">% off</option>
                            </NativeSelect>
                            <Input
                              id={`extra-${index}`}
                              inputMode="decimal"
                              value={extra.value}
                              onChange={(event) => setExtra({ value: event.target.value })}
                              placeholder="None"
                            />
                          </div>
                        </Field>
                      )}
                      {entry?.problem ? (
                        <p className="text-[14px] font-bold text-sale">{entry.problem.charAt(0).toUpperCase() + entry.problem.slice(1)}.</p>
                      ) : (
                        entry?.discount && (
                          <p className="text-[14px] font-bold text-brand-strong">
                            {formatCurrency(entry.after)} each after the extra discount ({formatCurrency(sumMoney([entry.unit, -entry.after]))} off)
                          </p>
                        )
                      )}
                      {quoted && quoted.problems.length > 0 && <p className="text-[14px] font-bold text-sale">{quoted.problems.join(' ')}</p>}
                    </li>
                  );
                })}
              </ul>

              <dl className="flex flex-col gap-3 border-t border-line pt-4 text-[16px]">
                {extraOff > 0 && (
                  <div className="flex justify-between gap-4">
                    <dt className="text-ink-soft">Extra discounts</dt>
                    <dd className="font-bold text-brand-strong">−{formatCurrency(extraOff)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-soft">Subtotal</dt>
                  <dd className="font-bold">{formatCurrency(subtotal)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-soft">Delivery charges</dt>
                  <dd className="font-bold">
                    {deliveryCharges === undefined
                      ? '…'
                      : deliveryCharges === null
                        ? 'Choose the city'
                        : deliveryCharges === 0
                          ? 'Free'
                          : formatCurrency(deliveryCharges)}
                  </dd>
                </div>
                <RoundingRow amount={totals.roundingAdjustment} />
                <div className="flex items-center justify-between gap-4 border-t-2 border-line-strong pt-4">
                  <dt className="font-bold">Total</dt>
                  <dd className="font-display text-[22px] font-bold">
                    {formatCurrency(totals.total ?? subtotal)}
                    {deliveryCharges === null && <span className="ml-1 font-sans text-[15px] font-normal text-ink-muted">+ delivery</span>}
                  </dd>
                </div>
              </dl>

              {/* The minimum order is for online orders: a phone order may go below it. */}
              {quote && cart.length > 0 && minimumOrderShortfall(subtotal, quote.minimumOrderAmount) > 0 && (
                <Notice tone="info">Below the online minimum order of {formatCurrency(quote.minimumOrderAmount)}. Phone orders can still be placed.</Notice>
              )}

              {error && <Notice tone="error">{error}</Notice>}

              <form onSubmit={handleSubmitOrder}>
                <button
                  type="submit"
                  disabled={submitting || cart.length === 0 || !deliverySlot}
                  className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })}
                >
                  {submitting ? 'Creating order...' : 'Create order'}
                </button>
              </form>
            </>
          )}
        </aside>
      </div>

      {choosing && (
        <InkOptionsDialog
          product={choosing}
          open={Boolean(choosing)}
          onOpenChange={(open) => {
            if (!open) setChoosing(null);
          }}
          cart={{ lines: cart, add: addItem }}
        />
      )}
    </AdminShell>
  );
}
