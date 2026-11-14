import 'server-only';
import { roadDistanceKm, routesConfigured } from '@/lib/server/road-distance';
import { authorize, requireAdmin } from '../auth';
import { outsideAreaMessage, parseDeliverySettingsUpdate, parseLocation, publicSettings, quoteDelivery, unavailableMessage } from '../delivery';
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
  const settings = await deliverySettings();
  const delivery =
    entries.length > 0
      ? await quoteDelivery(quote.subtotal, parseLocation(ctx.params.deliveryLocation).location, settings, roadDistanceKm)
      : null;
  const deliveryCharges = delivery ? delivery.charge : 0;
  return renderJson({
    ok: quote.ok,
    lines: quote.lines,
    subtotal: quote.subtotal,
    deliveryCharges,
    total: deliveryCharges === null ? null : quote.subtotal + deliveryCharges,
    ...publicSettings(settings),
    delivery: delivery
      ? {
          status: delivery.status,
          distanceKm: delivery.distanceKm,
          maxKm: delivery.maxKm,
          problem: delivery.problem ?? null,
          // What to tell the customer when there is no charge to show.
          message:
            delivery.status === 'outside_area'
              ? outsideAreaMessage(delivery.maxKm ?? 0)
              : delivery.status === 'unavailable'
                ? unavailableMessage(delivery.problem)
                : null,
        }
      : { status: 'priced', distanceKm: null, maxKm: settings.deliveryPricing === 'distance' ? settings.deliveryMaxKm : null, problem: null, message: null },
  });
}

// GET /settings: how delivery is charged and the opening hours, for every page.
export async function showSettings(): Promise<Response> {
  return renderJson({ ...publicSettings(await deliverySettings()), storeHours: await loadStoreHours() });
}

// PUT /settings: the admin sets how delivery is charged (fixed, or by distance with the shop's
// location, the rate per km, the minimum charge and the maximum distance) and the free-delivery
// threshold (0 turns free delivery off); any of them, the others are kept.
export async function updateSettings(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'settings.update');
  const { next, errors } = parseDeliverySettingsUpdate(ctx.params, await deliverySettings(), routesConfigured());
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);
  await saveDeliverySettings(next);
  return renderJson({ ...publicSettings(await deliverySettings()), storeHours: await loadStoreHours() });
}
