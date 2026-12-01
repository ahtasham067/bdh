import 'server-only';
import { courierService, type CourierServiceCode } from '@/lib/courier-rate-card';
import type { ShipmentTypeNames } from '@/lib/courier-settings';
import { cityKey, findCity } from '@/lib/pakistan-cities';
import { BRAND } from '@/lib/brand';
import { STORE_CONTACT, STORE_OUTLETS, outletAddress } from '@/lib/store-contact';
import {
  CourierError,
  RETRYABLE_KINDS,
  type Booking,
  type BookingRequest,
  type CourierCity,
  type CourierErrorKind,
  type CourierProvider,
  type TrackingEvent,
} from '@/lib/server/courier/types';
import { bookingProblem, codAmountFor, COURIER_MESSAGES, type CourierOrder } from './courier-rules';

// The one way an order is booked with the courier (docs/COURIER.md): staff's "Book now" and "Retry" on the
// admin's order page, the automatic booking right after an order is placed (or paid online), and the
// cron's retries all come here.
//
// Never two bookings for one order:
//   1. the booking is claimed in the database first (a shipments row 'booking'; a partial unique index
//      allows one 'booking' or 'booked' row per order), so a double click, a second admin or the cron at
//      the same moment gets "already booked" before the courier is called;
//   2. the courier knows the booking by the order's reference ("BDH-<id>"): once an order has been tried
//      before, the courier is asked for a booking under that reference first, and one it holds is
//      adopted instead of booking again (an answer lost to a timeout, a server stopped mid-call).
//
// An automatic booking never blocks or fails its order: it runs after the order is saved, every failure is
// saved on the shipment for the order page, and only failures that pass on their own (a timeout, the
// courier down) are tried again by the courier-sync cron, at most MAX_AUTO_ATTEMPTS times in all. A
// booking that needs a person (a city the courier doesn't list, a service without the courier's name)
// waits for staff: "needs attention". Logs name the order and the outcome's kind only, never the customer.

/** Tries in all for an automatic booking (the first, then the cron's). */
export const MAX_AUTO_ATTEMPTS = 3;
/** A booking still "booking" after this long never finished (the server stopped mid-call). */
export const STALE_BOOKING_MS = 5 * 60_000;

export const BOOKING_MESSAGES = {
  noOriginCity: (city: string) => `The courier's city list has no ${city} (the shop's city on Delivery charges), so parcels can't be sent from it.`,
  noCity: (city: string | null) =>
    city
      ? `The courier's city list has no city matching ${city}. Choose it from the courier's list, then Book now.`
      : "The order has no city. Choose it from the courier's list, then Book now.",
  cityNotServed: (city: string) => `The courier doesn't deliver to ${city}. Choose another city from its list.`,
  noShipmentType: (service: string) => `The courier's name for ${service} isn't set. Add it under Store → Delivery charges, then Retry.`,
  typeNotOffered: (type: string, city: string) => `The courier doesn't list "${type}" for ${city}. Choose another service or city.`,
  noConsignee: 'The order has no name, phone or address for the courier. Add them to the order first.',
  noWeight: "Enter the parcel's weight.",
  unexpected: 'Something went wrong while booking. Retry checks the courier first, so the order is never booked twice.',
  stale: "The last booking didn't finish. Retry checks the courier first, so the order is never booked twice.",
  cityList: "The courier's city list couldn't be loaded.",
} as const;

export interface BookingSettings {
  autoBook: boolean;
  shipmentTypes: ShipmentTypeNames;
  /** The shop's city (store_settings.courier_origin_city): where parcels leave from. */
  originCity: string;
}

export interface BookingOrder extends CourierOrder {
  id: number;
  instructions: string | null;
  delivery_type: string | null;
  delivery_service: string | null;
  delivery_weight_grams: number | null;
  /** When the order was placed (UTC): a courier booking made before it can't be this order's. */
  created_at?: string | null;
  /** Leopards' id of the city the customer chose (orders.delivery_quote.cityId); older orders have none. */
  delivery_city_id?: string | null;
  users: { name: string | null; email: string | null; phone_number: string | null; address: string | null; disabled_at?: string | null } | null;
  shipping_addresses: { id: number; name: string; email: string | null; phone: string; address: string | null; city: string | null }[];
}

/** What staff's booking form (or a retry's earlier try) sets instead of the order's own values. */
export interface BookingOverrides {
  cityId?: string | null;
  weightGrams?: number | null;
  pieces?: number | null;
  instructions?: string | null;
  service?: CourierServiceCode | null;
}

/** What a shipments row is created with (a claim, or a failure kept for the order page). */
export interface ShipmentDraft {
  orderId: number;
  provider: CourierProvider['name'];
  auto: boolean;
  adminId: number | null;
  codAmount: number;
  weightGrams: number;
  pieces: number;
  cityId: string | null;
  cityName: string | null;
  instructions: string | null;
  service: CourierServiceCode | null;
  shipmentType: string | null;
}

export interface ShipmentRecord {
  id: number;
  orderId: number;
  status: 'booking' | 'booked' | 'cancelled' | 'failed';
  trackingNumber: string | null;
  auto: boolean;
  attempts: number;
  retryAt: Date | null;
  cityId: string | null;
  weightGrams: number;
  pieces: number;
  instructions: string | null;
  service: CourierServiceCode | null;
  createdAt: Date;
}

export interface ShipmentUpdate {
  status?: ShipmentRecord['status'];
  trackingNumber?: string;
  slipUrl?: string | null;
  courierStatus?: string;
  courierStatusAt?: Date;
  events?: TrackingEvent[];
  bookedAt?: Date;
  error?: string | null;
  retryAt?: Date | null;
  attempts?: number;
  /** The courier's booking answer (keptAnswer). */
  bookingResponse?: Record<string, unknown>;
}

export interface ShipmentStore {
  /** The order's shipments, newest first. */
  history(orderId: number): Promise<ShipmentRecord[]>;
  /** A new 'booking' row; null when the order already has an active one (the unique index). */
  claimNew(draft: ShipmentDraft): Promise<number | null>;
  /** A failed row back to 'booking' for a retry, its fields refreshed; false if it isn't failed any more or another is active. */
  claimRetry(id: number, draft: ShipmentDraft, attempts: number): Promise<boolean>;
  update(id: number, fields: ShipmentUpdate): Promise<void>;
  /** A failure kept without calling the courier (needs attention, or the courier's list failed). */
  insertFailed(draft: ShipmentDraft, error: string, retryAt: Date | null): Promise<number>;
  /** Marks unfinished 'booking' rows created before `before` failed (all orders, or one). */
  releaseStale(before: Date, message: string, retryAutoUnder: number, orderId?: number): Promise<void>;
  /** Failed automatic bookings due for a retry. */
  dueRetries(now: Date, maxAttempts: number, limit: number): Promise<ShipmentRecord[]>;
}

export interface BookingDeps {
  provider: CourierProvider | null;
  now(): Date;
  settings(): Promise<BookingSettings>;
  /** The courier's cities (its saved list). */
  cities(provider: CourierProvider): Promise<CourierCity[]>;
  order(id: number): Promise<BookingOrder | null>;
  shipments: ShipmentStore;
  /** Bookings from here are test parcels (Leopards from a build that isn't the production site): marked so. */
  testBookings?: boolean;
  /** After a booking (made or adopted): the customer's WhatsApp message with the tracking number. Never throws. */
  onBooked?(orderId: number): Promise<void>;
  /** An automatic booking failed (the shop is emailed). Never throws. */
  onAutoFailed?(orderId: number, reason: string): Promise<void>;
}

/** Leads the special instructions of a booking made outside the production site, so no rider is sent. */
export const TEST_ORDER_NOTE = 'TEST ORDER - DO NOT PICK UP - WILL BE CANCELLED';

/** Instructions with the test note first (once), within the courier's 250 characters. */
export function withTestNote(instructions: string): string {
  const rest = instructions.startsWith(TEST_ORDER_NOTE) ? instructions.slice(TEST_ORDER_NOTE.length).replace(/^\s*\|\s*/, '') : instructions;
  return (rest.trim() ? `${TEST_ORDER_NOTE} | ${rest.trim()}` : TEST_ORDER_NOTE).slice(0, 250);
}

/** The shop as the sender: Outlet 1 (lib/store-contact.ts), its phone as digits. */
export function shopShipper() {
  return {
    name: BRAND.name,
    phone: STORE_CONTACT.phoneDisplay.replace(/\D/g, ''),
    email: STORE_CONTACT.email,
    address: outletAddress(STORE_OUTLETS[0]),
  };
}

export const orderReference = (orderId: number) => `BDH-${orderId}`;

/** Names compared as places: case, punctuation and spaces aside. */
const placeKey = (value: string) => cityKey(value).replace(/[^a-z0-9]+/g, '');

/**
 * The courier's city for one of ours: the courier city named like it (its name or one of our aliases for
 * it; case, dots and spaces aside) that takes parcels that way. Exactly one, or none: never a guess.
 */
export function matchCourierCity(name: string | null | undefined, cities: CourierCity[], role: 'origin' | 'destination'): CourierCity | null {
  if (!name?.trim()) return null;
  const listed = findCity(name);
  const wanted = new Set([name, ...(listed ? [listed.name, ...(listed.aliases ?? [])] : [])].map(placeKey).filter(Boolean));
  const allowed = (city: CourierCity) => (role === 'origin' ? city.allowAsOrigin : city.allowAsDestination) !== false;
  const matches = new Map(cities.filter((city) => allowed(city) && wanted.has(placeKey(city.name))).map((city) => [city.id, city]));
  return matches.size === 1 ? [...matches.values()][0] : null;
}

export type BookingPlan =
  | { ok: true; draft: ShipmentDraft; request: BookingRequest; placedAt: Date | null }
  | { ok: false; kind: 'not_bookable' | 'needs_attention'; code: 'not_bookable' | 'invalid_city' | 'needs_attention'; problem: string; draft: ShipmentDraft };

/**
 * What a booking would send for the order, or why it can't be sent. Pure: the order, the settings, the
 * courier's cities and staff's own values decide it.
 */
export function planBooking(
  order: BookingOrder,
  context: {
    settings: BookingSettings;
    cities: CourierCity[];
    provider: CourierProvider['name'];
    auto: boolean;
    adminId: number | null;
    /** A test booking (BookingDeps.testBookings): the instructions start with TEST_ORDER_NOTE. */
    testBooking?: boolean;
  },
  overrides: BookingOverrides = {},
): BookingPlan {
  const address = [...order.shipping_addresses].sort((a, b) => a.id - b.id)[0];
  const service = overrides.service !== undefined ? overrides.service : (courierService(order.delivery_service)?.code ?? null);
  const weight = overrides.weightGrams ?? order.delivery_weight_grams;
  const given = (overrides.instructions ?? order.instructions ?? '').trim().slice(0, 250) || null;
  const instructions = context.testBooking ? withTestNote(given ?? `Order ${orderReference(order.id)}`) : given;
  const draft: ShipmentDraft = {
    orderId: order.id,
    provider: context.provider,
    auto: context.auto,
    adminId: context.adminId,
    codAmount: codAmountFor(order),
    weightGrams: Math.min(100_000, Math.max(1, Math.round(weight ?? 1))),
    pieces: overrides.pieces ?? 1,
    cityId: null,
    cityName: null,
    instructions,
    service,
    shipmentType: null,
  };
  const fail = (kind: 'not_bookable' | 'needs_attention', problem: string, code?: 'invalid_city'): BookingPlan => ({
    ok: false,
    kind,
    code: code ?? kind,
    problem,
    draft,
  });

  const problem = bookingProblem(order);
  if (problem) return fail('not_bookable', problem);

  let city: CourierCity | null;
  if (overrides.cityId) {
    city = context.cities.find((entry) => entry.id === overrides.cityId) ?? null;
    if (!city) return fail('needs_attention', COURIER_MESSAGES.city, 'invalid_city');
    if (city.allowAsDestination === false) return fail('needs_attention', BOOKING_MESSAGES.cityNotServed(city.name), 'invalid_city');
  } else {
    // The Leopards city the customer chose (its id, kept with the order), while Leopards still delivers
    // there; else (an older order, a city gone from the list) the one city of that name, or staff choose.
    const chosen = order.delivery_city_id ? context.cities.find((entry) => entry.id === order.delivery_city_id) : undefined;
    city = chosen && chosen.allowAsDestination !== false ? chosen : matchCourierCity(address?.city, context.cities, 'destination');
    if (!city) return fail('needs_attention', BOOKING_MESSAGES.noCity(address?.city?.trim() || null), 'invalid_city');
  }
  draft.cityId = city.id;
  draft.cityName = city.name.slice(0, 100);

  if (!weight || !Number.isFinite(weight) || weight <= 0) return fail('needs_attention', BOOKING_MESSAGES.noWeight);

  const origin = matchCourierCity(context.settings.originCity, context.cities, 'origin');
  if (!origin) return fail('needs_attention', BOOKING_MESSAGES.noOriginCity(context.settings.originCity));

  // An order charged before courier services (no service): the courier's default type.
  if (service) {
    const name = context.settings.shipmentTypes[service]?.trim();
    if (!name) return fail('needs_attention', BOOKING_MESSAGES.noShipmentType(courierService(service)!.name));
    const offered = city.shipmentTypes?.length ? city.shipmentTypes.find((type) => type.trim().toLowerCase() === name.toLowerCase()) : name;
    if (!offered) return fail('needs_attention', BOOKING_MESSAGES.typeNotOffered(name, city.name));
    draft.shipmentType = offered.slice(0, 50);
  }

  const consignee = {
    name: (address?.name ?? order.users?.name ?? '').trim(),
    phone: (address?.phone ?? order.users?.phone_number ?? '').trim(),
    address: [(address?.address ?? order.users?.address ?? '').trim(), address?.city?.trim()].filter(Boolean).join(', '),
    // A closed account's email is a placeholder (milestone M0c), never sent to the courier.
    email: address?.email ?? (order.users?.disabled_at ? null : order.users?.email) ?? null,
  };
  if (!consignee.name || !consignee.phone || !(address?.address ?? order.users?.address)?.trim()) return fail('needs_attention', BOOKING_MESSAGES.noConsignee);

  const reference = orderReference(order.id);
  const placed = order.created_at ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(order.created_at) ? order.created_at : `${order.created_at}Z`) : null;
  return {
    ok: true,
    draft,
    placedAt: placed && !Number.isNaN(placed.getTime()) ? placed : null,
    request: {
      reference,
      consignee,
      shipper: shopShipper(),
      originCityId: origin.id,
      cityId: city.id,
      weightGrams: draft.weightGrams,
      pieces: draft.pieces,
      codAmount: Math.round(draft.codAmount),
      // The courier requires instructions: the order's own, else its reference.
      instructions: instructions ?? `Order ${reference}`,
      shipmentType: draft.shipmentType,
    },
  };
}

export type BookingOutcome =
  | { outcome: 'booked' | 'adopted'; shipmentId: number; trackingNumber: string }
  | { outcome: 'busy' }
  | { outcome: 'failed'; shipmentId: number; error: CourierError };

const kindOf = (error: unknown): CourierErrorKind => (error instanceof CourierError ? error.kind : 'unavailable');
const asCourierError = (error: unknown) => (error instanceof CourierError ? error : new CourierError('unavailable', BOOKING_MESSAGES.unexpected));
const httpsOnly = (url: string | null) => (url && /^https:\/\/[^\s]{1,990}$/.test(url) ? url : null);

/** The courier's booking answer as kept on the shipment: an object up to 10 kB (a bigger one is noted, not kept). */
export function keptAnswer(raw: Record<string, unknown>): Record<string, unknown> {
  const size = JSON.stringify(raw).length;
  return size <= 10_000 ? raw : { kept: false, reason: `answer of ${size} characters` };
}

/**
 * Could the courier's booking be this order's? Not one made before the order was placed (an order id used
 * again after a database restore, a test stack reset). A date alone counts for the whole of that day.
 */
function bookedSincePlaced(bookedAt: string | null | undefined, placedAt: Date | null): boolean {
  if (!bookedAt || !placedAt) return true;
  const time = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(bookedAt) ? `${bookedAt}T23:59:59+05:00` : bookedAt);
  return Number.isNaN(time) || time >= placedAt.getTime() - 1000;
}

/** A booking the courier already holds for the order: not one this shop knows is cancelled, nor one older than the order. */
async function existingBooking(provider: CourierProvider, plan: Extract<BookingPlan, { ok: true }>, history: ShipmentRecord[]) {
  const cancelled = new Set(history.filter((row) => row.status === 'cancelled' && row.trackingNumber).map((row) => row.trackingNumber));
  const held = await provider.findByReference(plan.request.reference);
  return (
    held.find((entry) => !cancelled.has(entry.trackingNumber) && !/cancel/i.test(entry.status) && bookedSincePlaced(entry.bookedAt, plan.placedAt)) ?? null
  );
}

/**
 * Books a planned order: claims it (a new row, or `retryOf`'s failed row), checks the courier for a booking
 * under the order's reference when the order was tried before, then books. Never throws for the courier's
 * failures: they are saved on the shipment and returned.
 */
export async function runBooking(
  deps: Pick<BookingDeps, 'provider' | 'now' | 'shipments' | 'onBooked'>,
  plan: Extract<BookingPlan, { ok: true }>,
  retryOf?: ShipmentRecord,
): Promise<BookingOutcome> {
  const provider = deps.provider!;
  const { shipments } = deps;
  const orderId = plan.draft.orderId;
  const history = await shipments.history(orderId);
  const attempts = retryOf ? retryOf.attempts + 1 : 1;
  const shipmentId = retryOf ? ((await shipments.claimRetry(retryOf.id, plan.draft, attempts)) ? retryOf.id : null) : await shipments.claimNew(plan.draft);
  if (shipmentId === null) return { outcome: 'busy' };

  const booked = async (
    trackingNumber: string,
    slipUrl: string | null,
    status: string,
    outcome: 'booked' | 'adopted',
    raw: Booking['raw'] = null,
  ): Promise<BookingOutcome> => {
    const now = deps.now();
    await shipments.update(shipmentId, {
      status: 'booked',
      trackingNumber,
      // Only a web address is kept: the label page links to it.
      slipUrl: httpsOnly(slipUrl),
      courierStatus: status.slice(0, 100),
      courierStatusAt: now,
      events: [{ status: status.slice(0, 100), at: now.toISOString() }],
      bookedAt: now,
      error: null,
      retryAt: null,
      ...(raw && { bookingResponse: keptAnswer(raw) }),
    });
    // The customer hears the tracking number (WhatsApp); its failure is shown on the order page.
    await deps.onBooked?.(orderId).catch(() => undefined);
    return { outcome, shipmentId, trackingNumber };
  };

  try {
    if (history.length > 0) {
      const held = await existingBooking(provider, plan, history);
      if (held) return await booked(held.trackingNumber, null, held.status || 'Booked', 'adopted');
    }
    try {
      const booking = await provider.book(plan.request);
      return await booked(booking.trackingNumber, booking.slipUrl, 'Booked', 'booked', booking.raw);
    } catch (error) {
      // The courier says it has this order already: take that booking.
      if (kindOf(error) !== 'duplicate') throw error;
      const held = await existingBooking(provider, plan, history);
      if (!held) throw error;
      return await booked(held.trackingNumber, null, held.status || 'Booked', 'adopted');
    }
  } catch (failure) {
    const error = asCourierError(failure);
    const retry = plan.draft.auto && RETRYABLE_KINDS.includes(error.kind) && attempts < MAX_AUTO_ATTEMPTS;
    await shipments.update(shipmentId, { status: 'failed', error: error.message.slice(0, 500), retryAt: retry ? deps.now() : null });
    return { outcome: 'failed', shipmentId, error };
  }
}

function log(orderId: number, what: string): void {
  console.info(`[courier] order ${orderId} ${what}`);
}

export type AutoOutcome = 'off' | 'skipped' | 'missing' | 'needs_attention' | 'booked' | 'adopted' | 'failed' | 'busy' | 'error';

/**
 * The automatic booking, right after an order is saved (or paid online): only while the switch is on, for
 * a delivery order that can be booked and was never tried. Never throws: whatever happens, the order
 * stands, and the outcome is on its shipment.
 */
export async function autoBook(deps: BookingDeps, rawOrderId: number | string): Promise<AutoOutcome> {
  const orderId = Number(rawOrderId);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return 'missing';
  try {
    const provider = deps.provider;
    if (!provider) return 'off';
    const settings = await deps.settings();
    if (!settings.autoBook) return 'off';
    const order = await deps.order(orderId);
    if (!order) return 'missing';
    // Only an Approved order (confirmed on WhatsApp, paid online, or approved by staff); pickup orders,
    // and orders from before courier delivery, are never booked automatically.
    if (order.status !== 'approved' || order.delivery_type !== 'delivery' || bookingProblem(order)) return 'skipped';
    // Booked or tried already (staff, or an earlier run): staff and the cron take it from there.
    if ((await deps.shipments.history(orderId)).length > 0) return 'skipped';
    const context = { settings, provider: provider.name, auto: true, adminId: null, testBooking: deps.testBookings };
    let cities: CourierCity[];
    try {
      cities = await deps.cities(provider);
    } catch (error) {
      const plan = planBooking(order, { ...context, cities: [] });
      const retry = RETRYABLE_KINDS.includes(kindOf(error));
      const reason = `${BOOKING_MESSAGES.cityList} ${asCourierError(error).message}`.slice(0, 500);
      await deps.shipments.insertFailed(plan.draft, reason, retry ? deps.now() : null);
      log(orderId, `automatic booking failed (${kindOf(error)})`);
      await alertFailed(deps, orderId, reason);
      return 'failed';
    }
    const plan = planBooking(order, { ...context, cities });
    if (!plan.ok) {
      if (plan.kind === 'not_bookable') return 'skipped';
      await deps.shipments.insertFailed(plan.draft, plan.problem, null);
      log(orderId, 'automatic booking needs attention');
      await alertFailed(deps, orderId, plan.problem);
      return 'needs_attention';
    }
    const result = await runBooking(deps, plan);
    log(orderId, result.outcome === 'failed' ? `automatic booking failed (${result.error.kind})` : `automatic booking ${result.outcome}`);
    if (result.outcome === 'failed') await alertFailed(deps, orderId, result.error.message);
    return result.outcome;
  } catch (error) {
    console.warn(`[courier] order ${orderId} automatic booking stopped (${error instanceof Error ? error.name : 'error'})`);
    return 'error';
  }
}

/** Tells the shop an automatic booking failed (deps.onAutoFailed: the alert email); never throws. */
async function alertFailed(deps: Pick<BookingDeps, 'onAutoFailed'>, orderId: number, reason: string): Promise<void> {
  await deps.onAutoFailed?.(orderId, reason).catch(() => undefined);
}

export type RetryResult =
  | { outcome: 'booked' | 'adopted'; trackingNumber: string }
  | { outcome: 'busy' | 'nothing' }
  | { outcome: 'failed' | 'not_bookable' | 'needs_attention'; message: string };

/**
 * Tries an order's last failed booking again: staff's Retry (whatever the switch) or the cron's (`auto`).
 * The order's values are planned again (a fixed setting counts), the earlier try's city, weight, parcels
 * and instructions kept; the courier is asked first whether it holds the booking already.
 */
export async function retryBooking(
  deps: BookingDeps,
  orderId: number,
  options: { byCron: boolean; row?: ShipmentRecord; adminId?: number | null },
): Promise<RetryResult> {
  const provider = deps.provider;
  if (!provider) return { outcome: 'nothing' };
  await deps.shipments.releaseStale(new Date(deps.now().getTime() - STALE_BOOKING_MS), BOOKING_MESSAGES.stale, MAX_AUTO_ATTEMPTS, orderId);
  const history = await deps.shipments.history(orderId);
  if (history.some((row) => row.status === 'booking' || row.status === 'booked')) return { outcome: 'busy' };
  const last = options.row ?? history[0];
  if (!last || last.status !== 'failed' || (options.row && history[0]?.id !== options.row.id)) return { outcome: 'nothing' };
  const order = await deps.order(orderId);
  if (!order) return { outcome: 'nothing' };
  const settings = await deps.settings();
  const cities = await deps.cities(provider);
  const plan = planBooking(
    order,
    { settings, cities, provider: provider.name, auto: options.byCron ? true : last.auto, adminId: options.adminId ?? null, testBooking: deps.testBookings },
    { cityId: last.cityId, weightGrams: last.weightGrams, pieces: last.pieces, instructions: last.instructions, service: last.service },
  );
  if (!plan.ok) {
    await deps.shipments.update(last.id, { error: plan.problem, retryAt: null });
    return { outcome: plan.kind, message: plan.problem };
  }
  const result = await runBooking(deps, plan, last);
  if (result.outcome === 'failed') return { outcome: 'failed', message: result.error.message };
  if (result.outcome === 'busy') return { outcome: 'busy' };
  return { outcome: result.outcome, trackingNumber: result.trackingNumber };
}

/**
 * The cron's part (POST /courier/sync): unfinished bookings released, then failed automatic bookings due
 * a retry tried again, while the switch is on. Each order on its own: one failure never stops the rest.
 */
export async function retryAutoBookings(deps: BookingDeps, limit = 20): Promise<{ retried: number; booked: number; failed: number }> {
  const counts = { retried: 0, booked: 0, failed: 0 };
  if (!deps.provider || !(await deps.settings()).autoBook) return counts;
  await deps.shipments.releaseStale(new Date(deps.now().getTime() - STALE_BOOKING_MS), BOOKING_MESSAGES.stale, MAX_AUTO_ATTEMPTS);
  for (const row of await deps.shipments.dueRetries(deps.now(), MAX_AUTO_ATTEMPTS, limit)) {
    counts.retried += 1;
    try {
      const result = await retryBooking(deps, row.orderId, { byCron: true, row });
      if (result.outcome === 'booked' || result.outcome === 'adopted') counts.booked += 1;
      else if ('message' in result) {
        counts.failed += 1;
        await alertFailed(deps, row.orderId, result.message);
      }
      // Superseded (staff booked the order since, or a newer try is on it): never due again.
      else await deps.shipments.update(row.id, { retryAt: null });
      log(row.orderId, `automatic booking retried: ${result.outcome}`);
    } catch (error) {
      counts.failed += 1;
      // The courier's city list failed (or the database): counted as a try, again next run within the limit.
      const attempts = row.attempts + 1;
      await deps.shipments
        .update(row.id, {
          attempts,
          error: `${BOOKING_MESSAGES.cityList} ${asCourierError(error).message}`.slice(0, 500),
          retryAt: attempts < MAX_AUTO_ATTEMPTS && RETRYABLE_KINDS.includes(kindOf(error)) ? deps.now() : null,
        })
        .catch(() => undefined);
      log(row.orderId, `automatic booking retry stopped (${kindOf(error)})`);
      await alertFailed(deps, row.orderId, `${BOOKING_MESSAGES.cityList} ${asCourierError(error).message}`);
    }
  }
  return counts;
}
