import 'server-only';
import { bill } from '@/lib/bill';
import { parseDeliveryOption, parseDeliveryType, PICKUP_NOTE, PICKUP_OUTLET, pickupAddress, type DeliveryType } from '@/lib/delivery-type';
import { offeredMethods, paymentProvider, paymentTimeoutMinutes } from '@/lib/server/payments';
import { whatsappEnabled, whatsappHealth } from '@/lib/server/whatsapp';
import { authorize, can, requireAdmin } from '../auth';
import { deliveryCities } from '../courier-cities';
import { DELIVERY_FIELDS, parseDeliverySettingsUpdate, publicSettings, quoteDelivery, quoteMessage } from '../delivery';
import { renderJson, type ParamValue } from '../http';
import { quoteItems, type QuotedLine } from '../pricing';
import type { ActionContext } from '../router';
import { deliverySettings, saveDeliverySettings } from '../settings';
import { loadStoreHours } from '../store-hours';
import { itemInput } from './orders';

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
// Added after the port: the cart's live prices and stock, and the store's delivery settings.

const isHash = (value: ParamValue) => value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof File);

/** A quoted line as customers see it: the catalog weight stays on the server. */
function publicLine(line: QuotedLine): Omit<QuotedLine, 'weightGrams'> {
  const shown: Partial<QuotedLine> = { ...line };
  delete shown.weightGrams;
  return shown as Omit<QuotedLine, 'weightGrams'>;
}

/** The delivery type a cart or order asks for: delivery unless it says pickup (an older page: delivery). */
export function requestedDeliveryType(params: Record<string, unknown>): DeliveryType | 'invalid' {
  const type = parseDeliveryType(params.deliveryType);
  if (type === 'invalid') return 'invalid';
  if (type) return type;
  const option = parseDeliveryOption(params.deliveryOption);
  return option === 'invalid' ? 'invalid' : 'delivery';
}

// POST /cart/quote { items, deliveryType?, city? }: what each cart line costs now and how many can be
// bought, and the delivery charge (anyone may ask). A delivery is priced from the courier's rate card by
// the cart's weight and the city (lib/server/backend/delivery.ts); until a city of the shop's list
// (Leopards' cities) is given the charge is null and `delivery.status` says why (`unavailable`: no city
// is listed at all, so only pickup is possible). A pickup costs nothing. The courier service, the weight
// and the delivery time are never in the answer.
export async function cartQuote(ctx: ActionContext): Promise<Response> {
  const entries = Array.isArray(ctx.params.items) ? ctx.params.items.filter(isHash) : [];
  const quote = await quoteItems(entries.map(itemInput));
  const asked = requestedDeliveryType(ctx.params as Record<string, unknown>);
  const type: DeliveryType = asked === 'invalid' ? 'delivery' : asked;
  const [settings, cities] = await Promise.all([deliverySettings(), deliveryCities()]);
  const delivery = quoteDelivery({ type, city: ctx.params.city, subtotal: quote.subtotal, lines: quote.lines, settings, cities });
  // No items: nothing to deliver yet.
  const deliveryCharges = entries.length > 0 ? delivery.charge : 0;
  // The bill (lib/bill.ts): exact to the paisa, only the total rounded to a whole rupee, the difference
  // its own line. No total (nor adjustment) while the delivery charge isn't known.
  const totals = bill(quote.subtotal, deliveryCharges);
  return renderJson({
    ok: quote.ok,
    lines: quote.lines.map(publicLine),
    subtotal: totals.subtotal,
    deliveryCharges,
    roundingAdjustment: totals.roundingAdjustment,
    total: totals.total,
    deliveryType: type,
    ...publicSettings(settings),
    delivery: {
      status: delivery.status,
      city: delivery.city,
      free: delivery.free,
      message: quoteMessage(delivery),
    },
  });
}

/** Where pickup orders are collected, for the checkout and the app. */
function pickupInfo() {
  return { name: PICKUP_OUTLET.name, area: PICKUP_OUTLET.area, address: pickupAddress(), mapsUrl: PICKUP_OUTLET.mapsUrl, note: PICKUP_NOTE };
}

async function settingsJson() {
  return {
    ...publicSettings(await deliverySettings()),
    storeHours: await loadStoreHours(),
    pickup: pickupInfo(),
    whatsappConfirmation: whatsappEnabled(),
    onlinePayments: onlinePaymentsSettings(),
  };
}

// GET /settings: the free-delivery amount, the minimum order, the opening hours, where pickup orders are
// collected, and what the checkout offers, for every page. The courier's rates stay with the admin.
export async function showSettings(): Promise<Response> {
  return renderJson(await settingsJson());
}

// PUT /settings: the admin sets the free-delivery threshold (0 turns free delivery off) and the minimum
// order; either, the other is kept. The courier's rates: PUT /delivery-charges.
export async function updateSettings(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  // Added with sub-users: the minimum order is a store setting, the free-delivery amount delivery (a
  // request with neither, Rails' free-delivery message, counts as delivery). Without either right: 403.
  const admin = await ctx.auth.currentAdmin();
  if (!can(admin, 'delivery.update')) authorize(admin, 'settings.update');
  const sends = (key: string) => Object.prototype.hasOwnProperty.call(ctx.params, key);
  if (sends('minimumOrderAmount')) authorize(admin, 'settings.update');
  if (DELIVERY_FIELDS.some(sends) || !sends('minimumOrderAmount')) authorize(admin, 'delivery.update');
  const { next, errors } = parseDeliverySettingsUpdate(ctx.params, await deliverySettings());
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);
  await saveDeliverySettings(next);
  return renderJson(await settingsJson());
}

// GET /cities (added for delivery by city): the city list of every address form, for the website and the
// mobile app: the cities Leopards delivers to, by Leopards' own names, alphabetical (lib/delivery-cities.ts).
// Empty while no list is saved: delivery is then not available, only pickup.
export async function cities(): Promise<Response> {
  return renderJson({ cities: (await deliveryCities()).map(({ name }) => ({ name })) });
}

// GET /whatsapp/health (added later): the admin's WhatsApp set-up check in Settings: the missing
// settings (names only), the shop's number as Meta sees it, and the template. Admins who change settings.
export async function whatsappHealthAction(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'settings.update');
  return renderJson(await whatsappHealth());
}
