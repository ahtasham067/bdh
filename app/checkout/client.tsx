'use client';

import React from 'react';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { inkButton, inkLink } from '@/components/ink/button';
import { CityPicker } from '@/components/ink/city-picker';
import { DeliveryTypePicker } from '@/components/ink/delivery-type-picker';
import { Field } from '@/components/ink/form';
import { SavedAddresses, saveAddress, setSavedAddressCity as saveAddressCity } from '@/components/ink/saved-addresses';
import { Notice } from '@/components/ink/notice';
import { OrderInstructionsField } from '@/components/ink/order-instructions-field';
import { PageHead } from '@/components/ink/page-head';
import { RoundingRow } from '@/components/ink/rounding-row';
import { ShellMessage, StoreShell } from '@/components/ink/store-shell';
import { bill, itemsSubtotal } from '@/lib/bill';
import { formatCurrency } from '@/lib/currency';
import { lineTotal } from '@/lib/money';
import { minimumOrderHint, minimumOrderMessage, minimumOrderShortfall } from '@/lib/minimum-order';
import { closedMessage, SLOT_MESSAGES } from '@/lib/delivery-slots';
import { PICKUP_OUTLET, type DeliveryType } from '@/lib/delivery-type';
import { authFetch, getAccessToken, readSession } from '@/lib/client/auth-session';
import { type CartLine, clearCart, lineKey, lineTitle, orderItem, readCart } from '@/lib/client/cart';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';
import { forgetGuestDetails, readGuestDetails, saveGuestDetails } from '@/lib/client/guest-details';
import { checkoutParams, trackPixel, trackPurchase } from '@/lib/client/meta-pixel';
import { validateCustomerContact, validateGuestContact } from '@/lib/guest-checkout';
import { CITY_MESSAGES, listedCity } from '@/lib/delivery-cities';
import { parseOrderInstructions } from '@/lib/order-instructions';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { TERMS_PATH } from '@/lib/terms';
import { fetchCartQuote, useCartQuote, type CartQuote } from '@/hooks/use-cart-quote';
import { useDeliveryCities } from '@/hooks/use-delivery-cities';
import { useOrdering } from '@/hooks/use-ordering';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { COD, isOnlineMethod, ONLINE_METHODS } from '@/lib/payments';
import { goToPayment, rememberPayment, type PendingPayment } from '@/lib/client/payments';

const PLACE_ORDER = { action: 'place your order' };
const PLACE_GUEST_ORDER = {
  action: 'place your order',
  byStatus: { 429: 'Too many orders from this phone number or network. Please try again later, or call or WhatsApp us to order.' },
};

const EMPTY_FORM = { name: '', email: '', phone: '', address: '', city: '' };

export default function CheckoutPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [userAuth, setUserAuth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [itemProblems, setItemProblems] = useState<string[]>([]);
  const [loginRequired, setLoginRequired] = useState(false);
  // No session: checkout as a guest (no account needed).
  const [guest, setGuest] = useState(false);
  const [guestSaved, setGuestSaved] = useState(false);
  // The shop's city list (Leopards' cities). With none listed, delivery isn't available: pickup only.
  const { cities, loaded: citiesLoaded } = useDeliveryCities();
  const deliveryUnavailable = citiesLoaded && cities.length === 0;
  // Delivered by courier (a city and an address), or picked up from the shop.
  const [chosenType, setDeliveryType] = useState<DeliveryType>('delivery');
  const deliveryType: DeliveryType = deliveryUnavailable ? 'pickup' : chosenType;
  const pickup = deliveryType === 'pickup';
  // A logged-in customer: the saved address used (with its saved city, which may be none: an address
  // saved before cities, or a city no longer on the list), and whether to save this one.
  const [savedAddressId, setSavedAddressId] = useState<number | null>(null);
  const [savedAddressCity, setSavedAddressCity] = useState<string | null>(null);
  const [saveThisAddress, setSaveThisAddress] = useState(false);
  const [addressLabel, setAddressLabel] = useState('Home');
  const [triedToOrder, setTriedToOrder] = useState(false);
  const settings = useStoreSettings();

  const [formData, setFormData] = useState(EMPTY_FORM);

  const [pickedPayment, setPaymentMethod] = useState<string>(COD);
  // Whether the shop takes orders today, from the server's clock (asked again every minute).
  const { status: ordering, refresh: refreshOrdering } = useOrdering({ fresh: true, pollMs: 60_000 });
  const closed = ordering !== null && !ordering.open;
  // Optional: sent only when something is written.
  const [instructions, setInstructions] = useState('');

  // The city as the list names it; a delivery is priced only once there is one.
  const city = listedCity(formData.city, cities)?.name ?? '';
  // The saved address's city (or a guest's remembered one) isn't on the list (any more): chosen again.
  const savedAddressNeedsCity = savedAddressId !== null && citiesLoaded && !listedCity(savedAddressCity, cities);
  const staleCity = citiesLoaded && !city && formData.city.trim() ? formData.city.trim() : null;
  // The server's prices, stock and delivery charge for the cart (by the city and the parcel's weight, or
  // nothing for a pickup); it charges exactly these.
  const { quote, error: quoteError, retry: retryQuote } = useCartQuote(loading ? null : cart, { deliveryType, city: pickup ? null : city || null });
  const subtotal = quote?.subtotal ?? itemsSubtotal(cart.map((item) => ({ unitPrice: Number(item.price), quantity: item.quantity })));
  const deliveryCharges = pickup ? 0 : quote?.deliveryCharges;
  // The bill (lib/bill.ts), as the server totals the order: only the total is rounded to a whole rupee.
  const totals = bill(subtotal, deliveryCharges ?? null);
  const total = totals.total ?? totals.subtotal;
  const threshold = quote?.freeDeliveryThreshold ?? settings?.freeDeliveryThreshold ?? 0;
  // A delivery without a listed city has no charge yet.
  const unpriced = !pickup && (deliveryCharges === null || deliveryCharges === undefined);
  // The online ways to pay the shop offers (PayFast; none while online payment is off).
  const onlineMethods = ONLINE_METHODS.filter((entry) => settings?.onlinePaymentMethods?.includes(entry.value));
  // A choice no longer offered falls back to cash on delivery.
  const paymentMethod = pickedPayment === COD || onlineMethods.some((entry) => entry.value === pickedPayment) ? pickedPayment : COD;
  const payingOnline = isOnlineMethod(paymentMethod);
  // The minimum order (items, before delivery), against the server's subtotal once it answers.
  const minimum = quote?.minimumOrderAmount ?? settings?.minimumOrderAmount ?? 0;
  const shortfall = quote ? minimumOrderShortfall(subtotal, minimum) : 0;
  const cityMissing = !pickup && !city;

  // Meta's InitiateCheckout, once per visit: the cart at the server's prices once it answers (at its
  // own if the quote fails). An empty cart goes back to the cart page and sends nothing.
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (loading || checkoutTracked.current || (!quote && !quoteError)) return;
    checkoutTracked.current = true;
    trackPixel('InitiateCheckout', checkoutParams(cart, subtotal));
  }, [loading, quote, quoteError, cart, subtotal]);

  useEffect(() => {
    const auth = readSession('customer');
    const cartItems = readCart();

    if (cartItems.length === 0) {
      router.push('/cart');
      return;
    }

    setCart(cartItems);
    if (auth) {
      const user: any = auth;
      setUserAuth(user);
      setFormData({
        name: user.name || '',
        email: user.email || '',
        phone: user.phone_number || '',
        address: user.address || '',
        city: '',
      });
    } else {
      // A guest: what they used last time on this device.
      const saved = readGuestDetails();
      setGuest(true);
      setGuestSaved(Boolean(saved));
      if (saved) setFormData(saved);
    }
    setLoading(false);
  }, [router]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  /** The server refused the order because the shop closed for today: its message, and the latest status. False for any other refusal. */
  const refusedBySchedule = (data: { code?: unknown; message?: unknown } | null): boolean => {
    if (data?.code !== 'store_closed' && data?.code !== 'slot_unavailable') return false;
    setError(typeof data.message === 'string' ? data.message : SLOT_MESSAGES.unavailable);
    void refreshOrdering();
    return true;
  };

  /**
   * An order to pay online is placed (its stock held for it): the customer goes to PayFast's page. The
   * Purchase is sent once the payment is confirmed (the result page), not now. If PayFast can't be
   * reached, the result page offers another try or cancelling the order.
   */
  const payOnline = async (order: Pick<PendingPayment, 'orderId' | 'guestToken'>, latest: CartQuote) => {
    const payment: PendingPayment = {
      ...order,
      purchase: {
        lines: latest.lines.map((line) => ({ productId: line.productId, unitPrice: line.unitPrice, quantity: line.quantity })),
        subtotal: latest.subtotal,
        deliveryCharges: latest.deliveryCharges,
        total: latest.total,
      },
      cart,
    };
    rememberPayment(payment);
    clearCart();
    const problem = await goToPayment(payment);
    if (problem) router.push('/payment/failed');
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setItemProblems([]);
    setLoginRequired(false);
    setTriedToOrder(true);

    // The details are checked as the server checks them: a name and a Pakistani mobile, and for a
    // delivery a city from the list and the address; the email is optional (lib/guest-checkout.ts).
    const details = { ...formData, city };
    const problems = (guest ? validateGuestContact(details, { pickup, cities }) : validateCustomerContact(details, { pickup, cities })).errors;
    if (problems.length > 0) {
      setError(problems.join(' '));
      return;
    }
    const note = parseOrderInstructions(instructions);
    if (note.error) {
      setError(note.error);
      return;
    }
    const withInstructions = note.instructions ? { instructions: note.instructions } : {};

    setSubmitting(true);

    try {
      // The shop open today, asked again just before ordering.
      const now = await refreshOrdering();
      if (now && !now.open) {
        setError(closedMessage(now));
        setSubmitting(false);
        return;
      }
      // Prices, stock and the delivery charge checked once more before the order: a problem is shown here, per item.
      const latest = await fetchCartQuote(cart, undefined, { deliveryType, city: pickup ? null : city });
      if (!latest.ok) {
        setItemProblems(latest.lines.flatMap((line) => line.problems));
        setError('Some items in your cart have changed. Please review your cart before placing the order.');
        setSubmitting(false);
        return;
      }
      if (minimumOrderShortfall(latest.subtotal, latest.minimumOrderAmount) > 0) {
        setError(minimumOrderMessage(latest.minimumOrderAmount, latest.subtotal));
        setSubmitting(false);
        return;
      }
      if (latest.deliveryCharges === null) {
        setError(latest.delivery.message ?? 'Please choose your city from the list.');
        setSubmitting(false);
        return;
      }
      // A delivery sends the city and the address; a pickup only who collects it.
      const shippingAddress = {
        name: formData.name,
        email: formData.email,
        phone: formData.phone,
        ...(!pickup && { address: formData.address, city }),
      };
      const order = {
        items: cart.map(orderItem),
        shippingAddress,
        paymentMethod,
        deliveryType,
        ...withInstructions,
        subtotal: latest.subtotal,
        deliveryCharges: latest.deliveryCharges,
        total: latest.total,
      };

      if (guest) {
        const response = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guest: true, ...order }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          if (refusedBySchedule(data)) {
            setSubmitting(false);
            return;
          }
          const problems = response.status === 422 && Array.isArray(data?.errors) ? data.errors.filter((entry: unknown) => typeof entry === 'string') : [];
          if (problems.length > 1) {
            setItemProblems(problems);
            setError('Your order could not be placed:');
          } else {
            setError(errorMessage(response.status, data, PLACE_GUEST_ORDER));
          }
          setSubmitting(false);
          return;
        }
        saveGuestDetails({ ...formData, city: city || formData.city });
        if (payingOnline) {
          await payOnline({ orderId: String(data.orderId), guestToken: data.guestToken }, latest);
          return;
        }
        clearCart();
        trackPurchase(data.orderId, latest);
        router.push(`/order-confirmation/${data.orderId}#t=${data.guestToken}`);
        return;
      }

      const token = await getAccessToken('customer');
      const headers: HeadersInit = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await authFetch('customer', '/api/orders', {
        method: 'POST',
        headers,
        // The product with its size, pack and color; the server prices every item again.
        body: JSON.stringify({ userId: userAuth.id, ...order }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        if (refusedBySchedule(data)) {
          setSubmitting(false);
          return;
        }
        const problems = response.status === 422 && Array.isArray(data?.errors) ? data.errors.filter((entry: unknown) => typeof entry === 'string') : [];
        if (problems.length > 1) {
          setItemProblems(problems);
          setError('Your order could not be placed:');
        } else {
          setError(errorMessage(response.status, data, PLACE_ORDER));
        }
        setLoginRequired(response.status === 401);
        setSubmitting(false);
        return;
      }

      // After the order, and never in its way: "Save this address to my account", or the city a saved
      // address didn't have (saved before cities) or had no longer on the list.
      if (!pickup && saveThisAddress && savedAddressId === null) {
        await saveAddress({ label: addressLabel.trim() || 'Home', address: formData.address, city }).catch(() => null);
      }
      if (!pickup && savedAddressId !== null && savedAddressNeedsCity) {
        await saveAddressCity(savedAddressId, city).catch(() => null);
      }
      if (payingOnline) {
        await payOnline({ orderId: String(data.orderId) }, latest);
        return;
      }
      clearCart();
      trackPurchase(data.orderId, latest);
      router.push(`/order-confirmation/${data.orderId}`);
    } catch (err) {
      setError(thrownErrorMessage(err, PLACE_ORDER));
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <StoreShell>
        <ShellMessage>Loading checkout...</ShellMessage>
      </StoreShell>
    );
  }

  return (
    <StoreShell>
      <PageHead title="Checkout" back={{ href: '/cart', label: 'Back to cart' }} />

      <div className="ink-container flex flex-col gap-6 pb-20 pt-10">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
          <form onSubmit={handleSubmitOrder} className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Your details</CardTitle>
                {guest && (
                  <CardDescription>
                    No account needed.{' '}
                    <Link href="/login?redirect=/checkout" className={inkLink}>
                      Have one? Log in
                    </Link>
                    {guestSaved && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          className={inkLink}
                          onClick={() => {
                            forgetGuestDetails();
                            setGuestSaved(false);
                            setFormData(EMPTY_FORM);
                          }}
                        >
                          Not you? Clear saved details
                        </button>
                      </>
                    )}
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                <Field label="Full name *" htmlFor="name">
                  <Input id="name" name="name" autoComplete="name" value={formData.name} onChange={handleInputChange} required />
                </Field>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <Field label="Email (optional)" htmlFor="email">
                    <Input id="email" name="email" type="email" autoComplete="email" value={formData.email} onChange={handleInputChange} />
                  </Field>
                  <Field label="Phone number *" htmlFor="phone">
                    <Input
                      id="phone"
                      name="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={formData.phone}
                      onChange={handleInputChange}
                      required
                      placeholder="0300 1234567"
                    />
                  </Field>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  Delivery or pickup{' '}
                  <span className="text-sale" aria-hidden="true">
                    *
                  </span>
                </CardTitle>
                <CardDescription>Delivery charges depend on your city and your parcel&apos;s weight. Pickup from {PICKUP_OUTLET.name} is free.</CardDescription>
              </CardHeader>
              <CardContent>
                <DeliveryTypePicker
                  value={deliveryType}
                  onChange={(next) => {
                    setDeliveryType(next);
                    setError('');
                  }}
                  deliveryCharge={deliveryCharges}
                  storeHours={settings?.storeHours}
                  deliveryUnavailable={deliveryUnavailable ? CITY_MESSAGES.unavailable : null}
                >
                  <div className="flex flex-col gap-5 border-t border-line pt-4">
                    {!guest && (
                      <SavedAddresses
                        selected={savedAddressId}
                        onPick={(saved) => {
                          setSavedAddressId(saved.id);
                          setSavedAddressCity(saved.city);
                          setFormData((previous) => ({ ...previous, address: saved.address, city: saved.city ?? '' }));
                        }}
                      />
                    )}
                    <Field
                      label="City *"
                      htmlFor="city"
                      hint={
                        staleCity
                          ? `${staleCity} isn't on our delivery list any more: please choose your city again${savedAddressNeedsCity ? ' and we will save it with your address' : ''}.`
                          : savedAddressNeedsCity && !city
                            ? 'This saved address has no city yet: choose it here and we will save it with your address.'
                            : undefined
                      }
                    >
                      <CityPicker
                        id="city"
                        cities={cities}
                        value={formData.city}
                        onChange={(chosen) => setFormData((previous) => ({ ...previous, city: chosen }))}
                        invalid={triedToOrder && cityMissing}
                      />
                    </Field>
                    <Field label="Address *" htmlFor="address">
                      <Input
                        id="address"
                        name="address"
                        autoComplete="street-address"
                        value={formData.address}
                        onChange={(event) => {
                          handleInputChange(event);
                          setSavedAddressId(null);
                          setSavedAddressCity(null);
                        }}
                        placeholder="House #, street, area and a nearby landmark"
                        required={!pickup}
                      />
                    </Field>
                    {!guest && savedAddressId === null && (
                      <div className="flex flex-col gap-3">
                        <label className="flex cursor-pointer items-center gap-2.5 text-[15px] text-ink">
                          <input
                            type="checkbox"
                            checked={saveThisAddress}
                            onChange={(event) => setSaveThisAddress(event.target.checked)}
                            className="size-5 shrink-0 accent-brand"
                          />
                          Save this address to my account
                        </label>
                        {saveThisAddress && (
                          <Field label="Name it" htmlFor="address-label" hint="Like Home or Office">
                            <Input id="address-label" value={addressLabel} maxLength={40} onChange={(event) => setAddressLabel(event.target.value)} />
                          </Field>
                        )}
                      </div>
                    )}
                    {quoteError && (
                      <p className="text-sale">
                        {quoteError}{' '}
                        <button type="button" onClick={retryQuote} className={inkLink}>
                          Try again
                        </button>
                      </p>
                    )}
                  </div>
                </DeliveryTypePicker>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Payment method</CardTitle>
              </CardHeader>
              <CardContent>
                <RadioGroup value={paymentMethod} onValueChange={setPaymentMethod} className="gap-4">
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="cod" id="cod" className="mt-0.5" />
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="cod" className="cursor-pointer">
                        {pickup ? 'Cash at pickup' : 'Cash on delivery (COD)'}
                      </Label>
                      <p className="text-[15px] text-ink-muted">{pickup ? 'Pay when you collect your order' : 'Pay when your order is delivered'}</p>
                    </div>
                  </div>
                  {onlineMethods.map((entry) => (
                    <div key={entry.value} className="flex items-start gap-3">
                      <RadioGroupItem value={entry.value} id={entry.value} className="mt-0.5" />
                      <div className="flex flex-col gap-1">
                        <Label htmlFor={entry.value} className="cursor-pointer">
                          {entry.label}
                        </Label>
                        <p className="text-[15px] text-ink-muted">{entry.hint}</p>
                      </div>
                    </div>
                  ))}
                </RadioGroup>
                {payingOnline && (
                  <Notice tone="info" className="mt-4">
                    After you place the order you go to PayFast to pay {formatCurrency(total)}. Your card, bank or wallet details are entered there, never on
                    this site. The order is held for you for {settings?.onlinePaymentsTimeout ?? 30} minutes while you pay.
                    {settings?.onlinePaymentsMode === 'sandbox' && ' (Test mode: no real money is taken.)'}
                  </Notice>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent>
                <OrderInstructionsField value={instructions} onChange={setInstructions} />
              </CardContent>
            </Card>

            {error && (
              <Notice tone="error">
                {error}
                {itemProblems.length > 0 && (
                  <>
                    <ul className="mt-1 list-disc pl-5">
                      {itemProblems.map((problem) => (
                        <li key={problem}>{problem}</li>
                      ))}
                    </ul>
                    <Link href="/cart" className={inkLink}>
                      Review your cart
                    </Link>
                  </>
                )}
                {loginRequired && (
                  <>
                    {' '}
                    <Link href="/login?redirect=/checkout" className={inkLink}>
                      Log in
                    </Link>
                  </>
                )}
              </Notice>
            )}

            {closed && ordering && (
              <Notice tone="warning" title="The shop is closed today">
                {closedMessage(ordering)}
              </Notice>
            )}

            {shortfall > 0 && (
              <Notice tone="info" title={`Minimum order ${formatCurrency(minimum)}`}>
                {minimumOrderHint(minimum, subtotal)} Delivery charges don&apos;t count toward it.{' '}
                <Link href="/cart" className={inkLink}>
                  Back to your cart
                </Link>
              </Notice>
            )}

            <button
              type="submit"
              className={inkButton({ tone: 'solid', size: 'xl', className: 'w-full' })}
              disabled={submitting || closed || (unpriced && !cityMissing) || shortfall > 0}
            >
              {submitting ? 'Placing order...' : payingOnline ? 'Place order and pay' : 'Place order'}
            </button>
            <p className="-mt-3 text-center text-[14px] leading-[1.5] text-ink-muted">
              By placing your order you agree to our{' '}
              <Link href={TERMS_PATH} className={inkLink}>
                Terms &amp; conditions
              </Link>{' '}
              and{' '}
              <Link href={RETURN_POLICY_PATH} className={inkLink}>
                Return &amp; refund policy
              </Link>
              .
            </p>
          </form>

          <aside className="flex h-fit flex-col gap-5 rounded-card bg-surface shadow-(--shadow-card) p-5 sm:p-6 lg:sticky lg:top-28">
            <h2 className="font-display text-[18px] font-black">Order summary</h2>
            <ul className="flex max-h-64 flex-col gap-3 overflow-y-auto text-[15px]">
              {cart.map((item, index) => {
                const quoted = quote?.lines[index];
                const price = quoted?.unitPrice ?? Number(item.price);
                return (
                  <li key={lineKey(item)} className="flex flex-col gap-1">
                    <div className="flex justify-between gap-4">
                      <span className="text-ink-soft">
                        {lineTitle(item)} × {item.quantity}
                        {item.purchase === 'pack' && item.packSize ? ` (${item.quantity * item.packSize} pieces)` : ''}
                      </span>
                      <span className="shrink-0 font-bold">{formatCurrency(lineTotal(price, item.quantity))}</span>
                    </div>
                    {quoted && quoted.problems.length > 0 && <span className="text-[14px] font-bold text-sale">{quoted.problems.join(' ')}</span>}
                  </li>
                );
              })}
            </ul>

            <dl className="flex flex-col gap-3 border-t border-line pt-4 text-[16px]">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-soft">Subtotal</dt>
                <dd className="font-bold">{formatCurrency(subtotal)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-soft">
                  Delivery charges
                  {pickup && <span className="block text-[14px]">Pickup from shop</span>}
                </dt>
                <dd className="font-bold">
                  {pickup
                    ? 'Free'
                    : deliveryCharges === undefined
                      ? '…'
                      : deliveryCharges === null
                        ? 'Choose your city'
                        : deliveryCharges === 0
                          ? 'Free'
                          : formatCurrency(deliveryCharges)}
                </dd>
              </div>
              <RoundingRow amount={totals.roundingAdjustment} />
              <div className="flex items-center justify-between gap-4 border-t-2 border-line-strong pt-4">
                <dt className="font-bold">Total</dt>
                <dd className="font-display text-[22px] font-black">
                  {formatCurrency(total)}
                  {!pickup && deliveryCharges === null && <span className="ml-1 font-sans text-[15px] font-normal text-ink-muted">+ delivery</span>}
                </dd>
              </div>
            </dl>
            {quote && !pickup && threshold > 0 && subtotal < threshold && (
              <p className="rounded-[14px] bg-tint-green px-3 py-2 text-[14px] text-ink">Add {formatCurrency(threshold - subtotal)} more for free delivery.</p>
            )}
            <div className="flex flex-col gap-1 border-t border-line pt-4 text-[14px] text-ink-muted">
              {minimum > 0 && <p>Minimum order: {formatCurrency(minimum)} in items, before delivery</p>}
              <p>Cash on delivery available</p>
            </div>
          </aside>
        </div>
      </div>
    </StoreShell>
  );
}
