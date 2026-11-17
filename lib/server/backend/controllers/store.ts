import 'server-only';
import { bill } from '@/lib/bill';
import { parseDeliveryOption } from '@/lib/delivery-options';
import { placesEnabled } from '@/lib/server/places';
import { offeredMethods, paymentProvider, paymentTimeoutMinutes } from '@/lib/server/payments';

/** Online payment (docs/PAYMENTS.md), for the checkout: on or off, sandbox or live, the ways offered. No key. */
function onlinePaymentsSettings() {
  const provider = paymentProvider();
  return provider
    ? {
        enabled: true,
        provider: provider.name,
        mode: provider.mode,
        methods: offeredMethods(),
        timeoutMinutes: paymentTimeoutMinutes(),
      }
    : { enabled: false, methods: [] };
}
import { whatsappEnabled, whatsappHealth } from '@/lib/server/whatsapp';
import { roadDistanceKm, routesConfigured } from '@/lib/server/road-distance';
import { authorize, can, requireAdmin } from '../auth';
import { DELIVERY_MESSAGES, DELIVERY_FIELDS, parseDeliverySettingsUpdate, parseLocation, publicSettings, quoteDelivery, unavailableMessage } from '../delivery';
import { renderJson, type ParamValue } from '../http';
import { quoteItems } from '../pricing';
import type { ActionContext } from '../router';
import { deliverySettings, saveDeliverySettings } from '../settings';
import { loadStoreHours } from '../store-hours';
import { itemInput } from './orders';

// Added after the port: the cart's live prices and stock, and the store's delivery settings.

const isHash = (value: ParamValue) => value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof File);

// POST /cart/quote: what each cart line costs now and how many can be bought (anyone may ask). When
// delivery is charged by distance, `deliveryLocation` ({ lat, lng }) prices it by road; until then (or
// when the distance can't be worked out) the charge is null and `delivery.status` says why.
export async function cartQuote(ctx: ActionContext): Promise<Response> {
  const entries = Array.isArray(ctx.params.items) ? ctx.params.items.filter(isHash) : [];
  const quote = await quoteItems(entries.map(itemInput));
  // The checkout's delivery option (added after the port); none: the mode's charge, as before.
  const asked = parseDeliveryOption(ctx.params.deliveryOption);
  const option = asked === 'invalid' ? null : asked;
  const settings = await deliverySettings();
  // The checkout says so when its map couldn't load: no pin is coming (the shop confirms the charge).
  const noPin = ctx.params.noDeliveryPin === true;
  const delivery =
    entries.length > 0
      ? await quoteDelivery(quote.subtotal, parseLocation(ctx.params.deliveryLocation).location, settings, roadDistanceKm, option, { noPin })
      : null;
  // A charge to be confirmed by the shop is no charge yet: the bill shows the items alone.
  const deliveryCharges = delivery ? (delivery.status === 'to_confirm' ? 0 : delivery.charge) : 0;
  // The bill (lib/bill.ts): exact to the paisa, only the total rounded to a whole rupee, the difference
  // its own line. No total (nor adjustment) while the delivery charge isn't known.
  const totals = bill(quote.subtotal, deliveryCharges);
  return renderJson({
    ok: quote.ok,
    lines: quote.lines,
    subtotal: totals.subtotal,
    deliveryCharges,
    roundingAdjustment: totals.roundingAdjustment,
    total: totals.total,
    ...publicSettings(settings),
    delivery: delivery
      ? {
          status: delivery.status,
          distanceKm: delivery.distanceKm,
          distanceSource: delivery.distanceSource ?? null,
          maxKm: delivery.maxKm,
          problem: delivery.problem ?? null,
          option: delivery.option ?? null,
          // What to tell the customer when there is no charge to show.
          message:
            delivery.status === 'to_confirm' ? DELIVERY_MESSAGES.toConfirm : delivery.status === 'unavailable' ? unavailableMessage(delivery.problem) : null,
        }
      : { status: 'priced', distanceKm: null, maxKm: settings.deliveryPricing === 'distance' ? settings.deliveryMaxKm : null, problem: null, message: null },
  });
}

// GET /settings: how delivery is charged, the opening hours, and whether the checkout's place search
// is set up (GOOGLE_MAPS_SERVER_API_KEY), for every page.
export async function showSettings(): Promise<Response> {
  return renderJson({
    ...publicSettings(await deliverySettings()),
    storeHours: await loadStoreHours(),
    placesEnabled: placesEnabled(),
    // Whether road distances can be asked for (else delivery by distance uses the straight line).
    roadDistance: routesConfigured(),
    whatsappConfirmation: whatsappEnabled(),
    onlinePayments: onlinePaymentsSettings(),
  });
}

// PUT /settings: the admin sets how delivery is charged (fixed, or by distance with the shop's
// location, the rate per km, the minimum charge and the maximum distance) and the free-delivery
// threshold (0 turns free delivery off); any of them, the others are kept.
export async function updateSettings(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  // Added with sub-users: the minimum order is a store setting, everything else delivery (a request
  // with neither, Rails' free-delivery message, counts as delivery). Without either right: 403 as before.
  const admin = await ctx.auth.currentAdmin();
  if (!can(admin, 'delivery.update')) authorize(admin, 'settings.update');
  const sends = (key: string) => Object.prototype.hasOwnProperty.call(ctx.params, key);
  if (sends('minimumOrderAmount')) authorize(admin, 'settings.update');
  if (DELIVERY_FIELDS.some(sends) || !sends('minimumOrderAmount')) authorize(admin, 'delivery.update');
  const { next, errors } = parseDeliverySettingsUpdate(ctx.params, await deliverySettings());
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);
  await saveDeliverySettings(next);
  return renderJson({
    ...publicSettings(await deliverySettings()),
    storeHours: await loadStoreHours(),
    placesEnabled: placesEnabled(),
    // Whether road distances can be asked for (else delivery by distance uses the straight line).
    roadDistance: routesConfigured(),
    whatsappConfirmation: whatsappEnabled(),
    onlinePayments: onlinePaymentsSettings(),
  });
}

// GET /whatsapp/health (added later): the admin's WhatsApp set-up check in Settings: the missing
// settings (names only), the shop's number as Meta sees it, and the template. Admins who change settings.
export async function whatsappHealthAction(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'settings.update');
  return renderJson(await whatsappHealth());
}
