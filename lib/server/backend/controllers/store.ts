import 'server-only';
import { bill } from '@/lib/bill';
import { parseDeliveryOption } from '@/lib/delivery-options';
import { placesEnabled } from '@/lib/server/places';
import { paymentProvider, paymentTimeoutMinutes } from '@/lib/server/payments';
import { ONLINE_METHODS } from '@/lib/payments';

/** Online payment (docs/PAYMENTS.md), for the checkout: on or off, sandbox or live, the ways offered. No key. */
function onlinePaymentsSettings() {
  const provider = paymentProvider();
  return provider
    ? {
        enabled: true,
        provider: provider.name,
        mode: provider.mode,
        methods: ONLINE_METHODS.map((entry) => entry.value),
        timeoutMinutes: paymentTimeoutMinutes(),
      }
    : { enabled: false, methods: [] };
}
import { whatsappEnabled } from '@/lib/server/whatsapp';
import { roadDistanceKm, routesConfigured } from '@/lib/server/road-distance';
import { authorize, can, requireAdmin } from '../auth';
import {
  DELIVERY_MESSAGES,
  outsideAreaMessage,
  DELIVERY_FIELDS,
  parseDeliverySettingsUpdate,
  parseLocation,
  publicSettings,
  quoteDelivery,
  unavailableMessage,
} from '../delivery';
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
  const delivery =
    entries.length > 0 ? await quoteDelivery(quote.subtotal, parseLocation(ctx.params.deliveryLocation).location, settings, roadDistanceKm, option) : null;
  const deliveryCharges = delivery ? delivery.charge : 0;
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
          // Road km by distance; with city zones the distance from the city's centre stays on the server.
          distanceKm: delivery.pricing === 'zones' ? null : delivery.distanceKm,
          maxKm: delivery.maxKm,
          problem: delivery.problem ?? null,
          // What to tell the customer when there is no charge to show.
          option: delivery.option ?? null,
          zone: delivery.zone ?? null,
          message:
            delivery.status === 'outside_area'
              ? delivery.option === 'urgent' && delivery.zone === 'outside'
                ? DELIVERY_MESSAGES.urgentOutside
                : outsideAreaMessage(delivery.maxKm ?? 0)
              : delivery.status === 'unavailable'
                ? delivery.pricing === 'zones' && delivery.problem === 'not_configured'
                  ? DELIVERY_MESSAGES.zonesNotConfigured
                  : unavailableMessage(delivery.problem)
                : null,
        }
      : { status: 'priced', distanceKm: null, maxKm: settings.deliveryPricing === 'distance' ? settings.deliveryMaxKm : null, problem: null, message: null },
  });
}

// GET /settings: how delivery is charged, the opening hours, and whether the checkout's place search
// is set up (GOOGLE_MAPS_API_KEY), for every page.
export async function showSettings(): Promise<Response> {
  return renderJson({
    ...publicSettings(await deliverySettings()),
    storeHours: await loadStoreHours(),
    placesEnabled: placesEnabled(),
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
  const { next, errors } = parseDeliverySettingsUpdate(ctx.params, await deliverySettings(), routesConfigured());
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);
  await saveDeliverySettings(next);
  return renderJson({
    ...publicSettings(await deliverySettings()),
    storeHours: await loadStoreHours(),
    placesEnabled: placesEnabled(),
    whatsappConfirmation: whatsappEnabled(),
    onlinePayments: onlinePaymentsSettings(),
  });
}
