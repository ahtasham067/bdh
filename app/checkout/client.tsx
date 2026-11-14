'use client';

import React from "react"

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { inkButton, inkLink } from '@/components/ink/button';
import { DeliverySlotPicker } from '@/components/ink/delivery-slots';
import { Field } from '@/components/ink/form';
import { LocationPicker } from '@/components/ink/location-picker';
import { Notice } from '@/components/ink/notice';
import { OrderInstructionsField } from '@/components/ink/order-instructions-field';
import { PageHead } from '@/components/ink/page-head';
import { InkPill } from '@/components/ink/pill';
import { ShellMessage, StoreShell } from '@/components/ink/store-shell';
import { formatCurrency } from '@/lib/currency';
import { minimumOrderHint, minimumOrderMessage, minimumOrderShortfall } from '@/lib/minimum-order';
import { closedMessage, SLOT_MESSAGES } from '@/lib/delivery-slots';
import { authFetch, getAccessToken, readSession } from '@/lib/client/auth-session';
import { type CartLine, clearCart, lineKey, lineTitle, orderItem, readCart } from '@/lib/client/cart';
import { formatKm, type LatLng } from '@/lib/client/delivery-location';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';
import { forgetGuestDetails, readGuestDetails, saveGuestDetails } from '@/lib/client/guest-details';
import { checkoutParams, trackPixel, trackPurchase } from '@/lib/client/meta-pixel';
import { validateGuestContact } from '@/lib/guest-checkout';
import { parseOrderInstructions } from '@/lib/order-instructions';
import { STORE_CONTACT, STORE_PIN } from '@/lib/store-contact';
import { fetchCartQuote, useCartQuote, type CartQuote } from '@/hooks/use-cart-quote';
import { useOrdering } from '@/hooks/use-ordering';
import { useStoreSettings } from '@/hooks/use-store-settings';

const PLACE_ORDER = { action: 'place your order' };
const PLACE_GUEST_ORDER = {
  action: 'place your order',
  byStatus: { 429: 'Too many orders from this phone number or network. Please try again later, or call or WhatsApp us to order.' },
};
const PIN_KEY = 'deliveryPin';

const NEEDS_LOCATION = 'Please set your delivery location on the map so we can work out the delivery charge.';

/** What stops an order priced by distance, as one message; null when delivery is priced. */
function deliveryProblem(quote: CartQuote | null, location: LatLng | null): string | null {
  if (!quote || quote.deliveryPricing !== 'distance' || quote.deliveryCharges !== null) return null;
  if (!location || quote.delivery.status === 'needs_location') return NEEDS_LOCATION;
  return quote.delivery.message ?? NEEDS_LOCATION;
}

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
  const [location, setLocation] = useState<LatLng | null>(null);
  const settings = useStoreSettings();

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
  });

  const [paymentMethod, setPaymentMethod] = useState('cod');
  const [pickedSlot, setDeliverySlot] = useState('');
  const [slotTouched, setSlotTouched] = useState(false);
  // The delivery times on offer and whether the shop takes orders today, from the server's clock (asked
  // again every minute, so a time that closes meanwhile disappears).
  const { status: ordering, refresh: refreshOrdering } = useOrdering({ fresh: true, pollMs: 60_000 });
  const availableSlots = ordering?.options ?? [];
  const closed = ordering !== null && !ordering.open;
  // A chosen time that is no longer on offer counts as none chosen, so the customer picks another.
  const deliverySlot = ordering && !availableSlots.some((slot) => slot.id === pickedSlot) ? '' : pickedSlot;
  // Optional: sent only when something is written.
  const [instructions, setInstructions] = useState('');

  // The server's prices, stock and delivery charge for the cart (at the delivery pin); it charges exactly these.
  const { quote, error: quoteError, retry: retryQuote } = useCartQuote(loading ? null : cart, location);
  const subtotal = quote?.subtotal ?? cart.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);
  const deliveryCharges = quote?.deliveryCharges;
  const total = subtotal + (deliveryCharges ?? 0);
  const threshold = quote?.freeDeliveryThreshold ?? 0;
  // Delivery priced by distance needs the pin; the quote says so once it answers, the settings before.
  const byDistance = (quote?.deliveryPricing ?? settings?.deliveryPricing) === 'distance';
  const shop = quote?.storeLocation ?? settings?.storeLocation ?? null;
  const unpriced = byDistance && (deliveryCharges === null || deliveryCharges === undefined);
  // The minimum order (items, before delivery), against the server's subtotal once it answers.
  const minimum = quote?.minimumOrderAmount ?? settings?.minimumOrderAmount ?? 0;
  const shortfall = quote ? minimumOrderShortfall(subtotal, minimum) : 0;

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

  /**
   * The server refused the order because the shop closed for today or the chosen time closed meanwhile:
   * its message, the latest times, and a new choice to make. False for any other refusal.
   */
  const refusedBySchedule = (data: { code?: unknown; message?: unknown } | null): boolean => {
    if (data?.code !== 'store_closed' && data?.code !== 'slot_unavailable') return false;
    setError(typeof data.message === 'string' ? data.message : SLOT_MESSAGES.unavailable);
    if (data.code === 'slot_unavailable') setDeliverySlot('');
    void refreshOrdering();
    return true;
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setItemProblems([]);
    setLoginRequired(false);
    setSlotTouched(true);

    if (guest) {
      const problems = validateGuestContact(formData).errors;
      if (!deliverySlot) problems.push('Please choose a delivery time slot.');
      if (problems.length > 0) {
        setError(problems.join(' '));
        return;
      }
    } else if (!formData.name || !formData.email || !formData.phone || !formData.address || !deliverySlot) {
      setError('Please fill in your name, email, phone number and address, and choose a delivery time slot.');
      return;
    }
    if (byDistance && !location) {
      setError(NEEDS_LOCATION);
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
      // The shop open today and the chosen time still on offer, asked again just before ordering.
      const now = await refreshOrdering();
      if (now && !now.open) {
        setError(closedMessage(now));
        setSubmitting(false);
        return;
      }
      if (now && !now.options.some((slot) => slot.id === deliverySlot)) {
        setDeliverySlot('');
        setError(SLOT_MESSAGES.unavailable);
        setSubmitting(false);
        return;
      }
      // Prices and stock checked once more before the order: a problem is shown here, per item.
      const latest = await fetchCartQuote(cart, undefined, location);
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
      const notDelivered = deliveryProblem(latest, location);
      if (notDelivered) {
        setError(notDelivered);
        setSubmitting(false);
        return;
      }
      // The pin goes with the order only when delivery is priced by distance.
      const pin = latest.deliveryPricing === 'distance' && location ? { deliveryLocation: location } : {};

      if (guest) {
        const response = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guest: true,
            items: cart.map(orderItem),
            shippingAddress: { name: formData.name, email: formData.email, phone: formData.phone, address: formData.address },
            paymentMethod,
            deliverySlot,
            ...pin,
            ...withInstructions,
            subtotal: latest.subtotal,
            deliveryCharges: latest.deliveryCharges,
            total: latest.total,
          }),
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
        saveGuestDetails(formData);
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
        body: JSON.stringify({
          userId: userAuth.id,
          // The product with its size, pack and color; the server prices every item again.
          items: cart.map(orderItem),
          shippingAddress: {
            name: formData.name,
            email: formData.email,
            phone: formData.phone,
            address: formData.address,
          },
          paymentMethod,
          deliverySlot,
          ...pin,
          ...withInstructions,
          subtotal: latest.subtotal,
          deliveryCharges: latest.deliveryCharges,
          total: latest.total,
        }),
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
                <CardTitle>Shipping information</CardTitle>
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
                            setFormData({ name: '', email: '', phone: '', address: '' });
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
                  <Field label={guest ? 'Email (optional)' : 'Email *'} htmlFor="email">
                    <Input id="email" name="email" type="email" autoComplete="email" value={formData.email} onChange={handleInputChange} required={!guest} />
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
                      placeholder={guest ? '0300 1234567' : undefined}
                    />
                  </Field>
                </div>

                <Field label="Address *" htmlFor="address">
                  <Input
                    id="address"
                    name="address"
                    autoComplete="street-address"
                    value={formData.address}
                    onChange={handleInputChange}
                    placeholder={guest ? 'House #, street, area and a nearby landmark' : 'Enter your delivery address'}
                    required
                  />
                </Field>
              </CardContent>
            </Card>

            {byDistance && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    Delivery location <span className="text-sale" aria-hidden="true">*</span>
                    {location && deliveryCharges !== null && deliveryCharges !== undefined && <InkPill tone="green">Set</InkPill>}
                  </CardTitle>
                  <CardDescription>
                    Delivery is priced by distance from our shop. Put the pin on the spot where we should deliver.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <LocationPicker
                    value={location}
                    onChange={setLocation}
                    start={shop ?? STORE_PIN}
                    shop={shop}
                    rememberKey={PIN_KEY}
                    mapLabel="Map: your delivery location"
                  >
                    {quote && location && quote.delivery.status === 'priced' && quote.delivery.distanceKm !== null && (
                      <p className="font-bold">
                        {formatKm(quote.delivery.distanceKm)} km by road from our shop · Delivery{' '}
                        {deliveryCharges === 0 ? 'free' : formatCurrency(deliveryCharges ?? 0)}
                      </p>
                    )}
                    {quote && location && quote.delivery.status === 'outside_area' && (
                      <p className="font-bold text-sale">
                        {deliveryProblem(quote, location)}{' '}
                        <a href={STORE_CONTACT.whatsappUrl} className={inkLink} target="_blank" rel="noreferrer">
                          Order on WhatsApp
                        </a>
                      </p>
                    )}
                    {quote && location && quote.delivery.status === 'unavailable' && (
                      <p className="font-bold text-sale">
                        {deliveryProblem(quote, location)}{' '}
                        {quote.delivery.problem === 'not_configured' ? (
                          <a href={STORE_CONTACT.whatsappUrl} className={inkLink} target="_blank" rel="noreferrer">
                            Order on WhatsApp
                          </a>
                        ) : (
                          <button type="button" onClick={retryQuote} className={inkLink}>
                            Try again
                          </button>
                        )}
                      </p>
                    )}
                    {quoteError && (
                      <p className="text-sale">
                        {quoteError}{' '}
                        <button type="button" onClick={retryQuote} className={inkLink}>
                          Try again
                        </button>
                      </p>
                    )}
                  </LocationPicker>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  Delivery time slot <span className="text-sale" aria-hidden="true">*</span>
                  {deliverySlot && <InkPill tone="green">Selected</InkPill>}
                </CardTitle>
                <CardDescription>Choose your preferred delivery time window. Times close as the day goes on, in the shop&apos;s time.</CardDescription>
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
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Payment method</CardTitle>
              </CardHeader>
              <CardContent>
                <RadioGroup value={paymentMethod} onValueChange={setPaymentMethod}>
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="cod" id="cod" className="mt-0.5" />
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="cod" className="cursor-pointer">
                        Cash on delivery (COD)
                      </Label>
                      <p className="text-[15px] text-ink-muted">Pay when your order is delivered</p>
                    </div>
                  </div>
                </RadioGroup>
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
              disabled={submitting || closed || !deliverySlot || unpriced || shortfall > 0}
            >
              {submitting ? 'Placing order...' : 'Place order'}
            </button>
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
                      <span className="shrink-0 font-bold">{formatCurrency(price * item.quantity)}</span>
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
                <dt className="text-ink-soft">Delivery charges</dt>
                <dd className="font-bold">
                  {deliveryCharges === undefined
                    ? '…'
                    : deliveryCharges === null
                      ? quote?.delivery.status === 'outside_area'
                        ? 'Not available here'
                        : quote?.delivery.status === 'unavailable' && location
                          ? 'Not worked out yet'
                          : 'Set your location'
                      : `${deliveryCharges === 0 ? 'Free' : formatCurrency(deliveryCharges)}${
                          quote?.delivery.distanceKm != null ? ` (${formatKm(quote.delivery.distanceKm)} km)` : ''
                        }`}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-t-2 border-line-strong pt-4">
                <dt className="font-bold">Total</dt>
                <dd className="font-display text-[22px] font-black">
                  {formatCurrency(total)}
                  {deliveryCharges === null && <span className="ml-1 font-sans text-[15px] font-normal text-ink-muted">+ delivery</span>}
                </dd>
              </div>
            </dl>
            {quote && threshold > 0 && subtotal < threshold && (
              <p className="rounded-[14px] bg-tint-green px-3 py-2 text-[14px] text-ink">
                Add {formatCurrency(threshold - subtotal)} more for free delivery.
              </p>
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
