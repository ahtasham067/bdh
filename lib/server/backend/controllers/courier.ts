import 'server-only';
import { parseCourierBookingSettings } from '@/lib/courier-settings';
import { cronBackendAuthorized } from '@/lib/server/cron-auth';
import { courierProvider, courierSetupProblem, courierTrackingUrl, CourierError, LIVE_TEST_WARNING, liveLeopardsTest } from '@/lib/server/courier';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { sendTrackingMessage, trackingMessageState, whatsappEnabled } from '@/lib/server/whatsapp';
import { authorize, requireAdmin } from '../auth';
import { BOOKING_MESSAGES, MAX_AUTO_ATTEMPTS, planBooking, retryAutoBookings, retryBooking, runBooking, STALE_BOOKING_MS } from '../courier-booking';
import { bookingProblem, codAmountFor, COURIER_MESSAGES, parseBookingFields } from '../courier-rules';
import { citySyncDue, citySyncOffMessage, courierCityStatus, syncCourierCities } from '../courier-cities';
import { recordTracking, type ShipmentRow } from '../courier-tracking';
import { bookingDeps, courierCityList, loadBookingOrder, shipmentStore } from '../courier-store';
import { check, db } from '../data';
import { RecordNotFound, renderJson } from '../http';
import type { ActionContext } from '../router';
import { courierBookingSettings, saveCourierBookingSettings } from '../settings';

// Courier booking from the admin's order page (docs/COURIER.md; added later). Staff with the Orders
// section book an order ("Book now"), try a failed booking again ("Retry"), see and refresh its tracking,
// cancel it before pickup, and ask the tariff when the courier offers one; the automatic booking (Store →
// Delivery charges, delivery.update) books delivery orders as they are placed. Vercel Cron refreshes
// booked parcels and retries automatic bookings daily. The cash to collect is the order's own total (0
// once paid online), never what a request says. Every booking goes through courier-booking.ts, which
// claims the order first (one active shipment per order, enforced by the database) and asks the courier
// for a booking under the order's reference before booking an order tried before.

const utcNow = () => new Date().toISOString().replace('Z', '');
const iso = (value: string | null) => (value ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`).toISOString() : null);

export function shipmentJson(row: ShipmentRow) {
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    trackingNumber: row.tracking_number,
    slipUrl: row.slip_url,
    codAmount: Number(row.cod_amount),
    weightKg: row.weight_grams / 1000,
    pieces: row.pieces,
    // Null only for a booking that needs attention before a courier city was found.
    city: row.destination_city_id ? { id: row.destination_city_id, name: row.destination_city_name ?? '' } : null,
    instructions: row.special_instructions,
    courierStatus: row.courier_status,
    courierStatusAt: iso(row.courier_status_at),
    events: row.tracking_events,
    delivered: row.delivered,
    error: row.error,
    lastSyncedAt: iso(row.last_synced_at),
    bookedAt: iso(row.booked_at),
    cancelledAt: iso(row.cancelled_at),
    // Added with automatic booking (20261128000001).
    auto: row.auto,
    attempts: row.attempts,
    retryAt: iso(row.retry_at),
    // A failed booking nobody will try again by itself: staff Book now or Retry.
    needsAttention: row.status === 'failed' && !row.retry_at,
    service: row.service,
    shipmentType: row.shipment_type,
  };
}

/** No courier connected: the general sentence, plus which Leopards setting is missing or wrong (names only). */
function offMessage(): string {
  const problem = courierSetupProblem();
  return problem ? `${COURIER_MESSAGES.off} ${problem}` : COURIER_MESSAGES.off;
}

const invalid = (problems: string[], code?: string) => renderJson({ message: problems.join(' '), errors: problems, ...(code && { code }) }, 422);

async function staff(ctx: ActionContext, action: 'order.show' | 'order.update' | 'delivery.update'): Promise<Response | { adminId: number | null }> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, action);
  return { adminId: admin?.id ?? null };
}

async function findOrder(rawId: unknown) {
  const order = await loadBookingOrder(rubyToI(rawId));
  if (!order) throw new RecordNotFound(`order ${String(rawId)}`);
  return order;
}

/** A booking still "booking" after 5 minutes never finished: failed, to be retried (the courier asked first). */
const releaseStale = (orderId: number) =>
  shipmentStore.releaseStale(new Date(Date.now() - STALE_BOOKING_MS), BOOKING_MESSAGES.stale, MAX_AUTO_ATTEMPTS, orderId);

/** The order's active shipment (booking or booked), else its latest. */
async function latestShipment(orderId: number): Promise<ShipmentRow | null> {
  const rows = check(await db().from('shipments').select('*').eq('order_id', orderId).order('id', { ascending: false }).limit(10)) as ShipmentRow[];
  return rows.find((row) => row.status === 'booked' || row.status === 'booking') ?? rows[0] ?? null;
}

function courierFailure(error: unknown): Response {
  if (error instanceof CourierError) return invalid([error.message], error.kind);
  throw error;
}

async function shipmentAnswer(orderId: number, status = 200): Promise<Response> {
  const shipment = await latestShipment(orderId);
  // With the tracking number's WhatsApp message, sent right after a booking (added with order tracking).
  return renderJson({ shipment: shipment ? shipmentJson(shipment) : null, trackingMessage: await trackingMessageState(orderId) }, status);
}

// GET /orders/:id/shipment: whether booking is set up, the courier, the order's shipment, the cash to
// collect, why it can't be booked now (if so), whether automatic booking is on and whether the courier
// gives a charge estimate.
export async function show(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'order.show');
  if (allowed instanceof Response) return allowed;
  const order = await findOrder(ctx.params.id);
  const provider = courierProvider();
  await releaseStale(order.id);
  const shipment = await latestShipment(order.id);
  return renderJson({
    enabled: provider !== null,
    courier: provider?.label ?? null,
    codAmount: codAmountFor(order),
    problem: provider ? bookingProblem(order) : offMessage(),
    shipment: shipment ? shipmentJson(shipment) : null,
    autoBook: provider ? (await courierBookingSettings()).autoBook : false,
    tariff: typeof provider?.tariff === 'function',
    // The live Leopards account from a build that isn't the production site: bookings are REAL parcels.
    ...(liveLeopardsTest() && { liveTest: LIVE_TEST_WARNING }),
    // Added with order tracking: the tracking number's WhatsApp message (null before one was tried).
    whatsapp: whatsappEnabled(),
    trackingMessage: await trackingMessageState(order.id),
    // The courier's own page for the parcel, when LEOPARDS_TRACKING_URL is set ("Open on Leopards").
    courierUrl: shipment?.status === 'booked' ? courierTrackingUrl(shipment.tracking_number) : null,
  });
}

// POST /orders/:id/shipment/whatsapp: staff's "Resend WhatsApp": the booked parcel's tracking number to
// the customer again. 422 with the reason when it can't go (WhatsApp off, not booked); the message's
// state either way.
export async function resendTracking(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'order.update');
  if (allowed instanceof Response) return allowed;
  const order = await findOrder(ctx.params.id);
  const result = await sendTrackingMessage(order.id, { resend: true });
  const trackingMessage = await trackingMessageState(order.id);
  if (result.status === 'skipped') return renderJson({ message: result.reason, errors: [result.reason], trackingMessage }, 422);
  return renderJson({ trackingMessage, ...(result.status === 'failed' && { message: result.error }) });
}

// GET /courier/cities: the courier's saved list (never fetched here: "Update Leopards cities" saves it).
export async function cities(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'order.update');
  if (allowed instanceof Response) return allowed;
  const provider = courierProvider();
  if (!provider) return invalid([offMessage()], 'off');
  try {
    const list = await courierCityList(provider);
    // Only the cities the courier delivers to.
    return renderJson({ cities: list.filter((city) => city.allowAsDestination !== false).map((city) => ({ id: city.id, name: city.name })) });
  } catch (error) {
    return courierFailure(error);
  }
}

// POST /orders/:id/shipment { cityId, weightKg, pieces, instructions, service? }: staff's "Book now".
export async function book(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'order.update');
  if (allowed instanceof Response) return allowed;
  const provider = courierProvider();
  if (!provider) return invalid([offMessage()], 'off');
  const order = await findOrder(ctx.params.id);
  const problem = bookingProblem(order);
  if (problem) return invalid([problem], 'not_bookable');
  const { fields, problems } = parseBookingFields(ctx.params as Record<string, unknown>);
  if (!fields) return invalid(problems);
  await releaseStale(order.id);

  const deps = bookingDeps(provider);
  try {
    const plan = planBooking(
      order,
      {
        settings: await deps.settings(),
        cities: await deps.cities(provider),
        provider: provider.name,
        auto: false,
        adminId: allowed.adminId,
        testBooking: deps.testBookings,
      },
      {
        cityId: fields.cityId,
        weightGrams: fields.weightGrams,
        pieces: fields.pieces,
        instructions: fields.instructions,
        ...(fields.service && { service: fields.service }),
      },
    );
    if (!plan.ok) return invalid([plan.problem], plan.code);
    const result = await runBooking(deps, plan);
    if (result.outcome === 'busy') return invalid([COURIER_MESSAGES.active], 'already_booked');
    console.info(
      `[courier] order ${order.id} ${result.outcome === 'failed' ? `booking failed (${result.error.kind})` : `${result.outcome} with ${provider.name}`}`,
    );
    if (result.outcome === 'failed') return courierFailure(result.error);
  } catch (error) {
    return courierFailure(error);
  }
  return shipmentAnswer(order.id, 201);
}

// POST /orders/:id/shipment/retry: staff's "Retry" on a failed booking (automatic or not, whatever the
// switch): the order's values planned again with the earlier try's city, weight, parcels and instructions.
export async function retry(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'order.update');
  if (allowed instanceof Response) return allowed;
  const provider = courierProvider();
  if (!provider) return invalid([offMessage()], 'off');
  const order = await findOrder(ctx.params.id);
  const problem = bookingProblem(order);
  if (problem) return invalid([problem], 'not_bookable');
  try {
    const result = await retryBooking(bookingDeps(provider), order.id, { byCron: false, adminId: allowed.adminId });
    console.info(`[courier] order ${order.id} retried: ${result.outcome}`);
    if (result.outcome === 'busy') return invalid([COURIER_MESSAGES.active], 'already_booked');
    if (result.outcome === 'nothing') return invalid([COURIER_MESSAGES.nothingToRetry], 'nothing_to_retry');
    if (result.outcome === 'failed' || result.outcome === 'not_bookable' || result.outcome === 'needs_attention') {
      return invalid([result.message], result.outcome);
    }
  } catch (error) {
    return courierFailure(error);
  }
  return shipmentAnswer(order.id, 201);
}

async function bookedShipment(orderId: number): Promise<ShipmentRow | null> {
  const shipment = await latestShipment(orderId);
  return shipment?.status === 'booked' && shipment.tracking_number ? shipment : null;
}

// POST /orders/:id/shipment/refresh: asks the courier where the parcel is now.
export async function refresh(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'order.update');
  if (allowed instanceof Response) return allowed;
  const provider = courierProvider();
  if (!provider) return invalid([offMessage()], 'off');
  const shipment = await bookedShipment((await findOrder(ctx.params.id)).id);
  if (!shipment) return invalid([COURIER_MESSAGES.notBooked]);
  try {
    await recordTracking(shipment, await provider.track(shipment.tracking_number!));
  } catch (error) {
    return courierFailure(error);
  }
  return shipmentAnswer(shipment.order_id);
}

// POST /orders/:id/shipment/cancel: before pickup only (the courier refuses after).
export async function cancel(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'order.update');
  if (allowed instanceof Response) return allowed;
  const provider = courierProvider();
  if (!provider) return invalid([offMessage()], 'off');
  const shipment = await bookedShipment((await findOrder(ctx.params.id)).id);
  if (!shipment) return invalid([COURIER_MESSAGES.notBooked]);
  try {
    await provider.cancel(shipment.tracking_number!);
  } catch (error) {
    return courierFailure(error);
  }
  check(
    await db()
      .from('shipments')
      .update({ status: 'cancelled', cancelled_at: utcNow(), courier_status: 'Cancelled', courier_status_at: utcNow(), retry_at: null, updated_at: utcNow() })
      .eq('id', shipment.id),
  );
  console.info(`[courier] order ${shipment.order_id} booking cancelled`);
  return shipmentAnswer(shipment.order_id);
}

// POST /orders/:id/shipment/tariff { cityId, weightKg }: the courier's charge estimate, when it offers one.
export async function tariff(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'order.update');
  if (allowed instanceof Response) return allowed;
  const provider = courierProvider();
  if (!provider) return invalid([offMessage()], 'off');
  if (!provider.tariff) return invalid([COURIER_MESSAGES.noTariff], 'no_tariff');
  const order = await findOrder(ctx.params.id);
  const { fields, problems } = parseBookingFields(ctx.params as Record<string, unknown>);
  if (!fields) return invalid(problems);
  try {
    return renderJson({ amount: await provider.tariff({ cityId: fields.cityId, weightGrams: fields.weightGrams, codAmount: codAmountFor(order) }) });
  } catch (error) {
    return courierFailure(error);
  }
}

// POST /courier/cities/sync: "Update Leopards cities" (delivery.update). One call for the courier's city
// list, saved whole; a failure (Leopards, an empty or much shorter answer) keeps the saved list and says
// why. Answers the list's status either way (502 with the reason when the refresh failed).
export async function syncCities(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'delivery.update');
  if (allowed instanceof Response) return allowed;
  const provider = courierProvider();
  if (!provider) {
    const message = citySyncOffMessage();
    return renderJson({ message, errors: [message], code: 'off' }, 422);
  }
  const result = await syncCourierCities(provider);
  const status = await courierCityStatus(provider.name);
  if (!result.ok) return renderJson({ message: result.error, errors: [result.error], cities: status }, 502);
  return renderJson({ cities: status });
}

// POST /courier/sync (the scheduled job: Supabase pg_cron every 30 minutes, and Vercel Cron daily; the
// cron secret): refreshes the courier's city list once a day (a failure keeps the saved one), retries
// failed automatic bookings that are due (while automatic booking is on), then refreshes booked parcels
// not yet delivered and not checked in the last 25 minutes, the longest unchecked first, moving each
// order with its parcel (On the way, Delivered). A tracking failure is counted on the shipment and tried
// again next time.
/** A parcel checked this recently (by /track or staff's Refresh) waits for the next run. */
const TRACKING_SYNC_GAP_MS = 25 * 60 * 1000;

export async function sync(ctx: ActionContext): Promise<Response> {
  if (!cronBackendAuthorized(ctx.request)) return renderJson({ error: 'Unauthorized' }, 401);
  const provider = courierProvider();
  if (!provider) return renderJson({ synced: 0, failed: 0, courier: null });
  const cityList = (await citySyncDue(provider.name)) ? await syncCourierCities(provider) : null;
  // A failure here (the database, the settings) must not stop the tracking below.
  const bookings = await retryAutoBookings(bookingDeps(provider)).catch((error: unknown) => {
    console.warn(`[courier] sync: automatic booking retries stopped (${error instanceof Error ? error.name : 'error'})`);
    return { retried: 0, booked: 0, failed: 0 };
  });
  const rows = check(
    await db()
      .from('shipments')
      .select('*')
      .eq('status', 'booked')
      .eq('delivered', false)
      .eq('provider', provider.name)
      .or(`last_synced_at.is.null,last_synced_at.lt.${new Date(Date.now() - TRACKING_SYNC_GAP_MS).toISOString().replace('Z', '')}`)
      .order('last_synced_at', { ascending: true, nullsFirst: true })
      .limit(50),
  ) as ShipmentRow[];
  let synced = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await recordTracking(row, await provider.track(row.tracking_number!));
      synced += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      check(
        await db()
          .from('shipments')
          .update({ sync_failures: row.sync_failures + 1, error: message.slice(0, 500), last_synced_at: utcNow() })
          .eq('id', row.id),
      );
    }
  }
  console.info(
    `[courier] sync: ${synced} refreshed, ${failed} failed; bookings retried ${bookings.retried}, booked ${bookings.booked}, failed ${bookings.failed}`,
  );
  const cities = cityList === null ? { skipped: true } : cityList.ok ? { ok: true, count: cityList.count } : { ok: false };
  return renderJson({ synced, failed, courier: provider.name, bookings, cities });
}

// GET /courier/settings: automatic booking and Leopards' shipment type names (delivery.update), whether a
// courier is connected, and the shipment types its city list names (suggestions for the names).
export async function settings(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'delivery.update');
  if (allowed instanceof Response) return allowed;
  return renderJson(await settingsJson());
}

async function settingsJson() {
  const provider = courierProvider();
  const saved = await courierBookingSettings();
  let suggestions: string[] = [];
  if (provider) {
    const rows = check(await db().from('courier_cities').select('shipment_types').eq('provider', provider.name)) as { shipment_types: string[] | null }[];
    suggestions = [
      ...new Set(
        rows
          .flatMap((row) => row.shipment_types ?? [])
          .map((name) => name.trim())
          .filter(Boolean),
      ),
    ]
      .sort()
      .slice(0, 30);
  }
  return {
    autoBook: saved.autoBook,
    shipmentTypes: saved.shipmentTypes,
    courier: provider?.label ?? null,
    suggestions,
    // Added with Leopards' city list: its last refresh, and the live-account warning (see show).
    cities: await courierCityStatus(),
    ...(liveLeopardsTest() && { liveTest: LIVE_TEST_WARNING }),
  };
}

// PUT /courier/settings { autoBook, shipmentTypes: { express, economy, overland } }: saved together
// through save_courier_booking_settings (which checks the admin's right again).
export async function updateSettings(ctx: ActionContext): Promise<Response> {
  const allowed = await staff(ctx, 'delivery.update');
  if (allowed instanceof Response) return allowed;
  const { settings: parsed, problems } = parseCourierBookingSettings(ctx.params);
  if (!parsed) {
    const errors = problems.map((problem) => problem.message);
    return renderJson({ message: errors.join(' '), errors, problems: problems.map((problem) => ({ path: problem.field, message: problem.message })) }, 422);
  }
  await saveCourierBookingSettings(allowed.adminId!, parsed);
  return renderJson(await settingsJson());
}
