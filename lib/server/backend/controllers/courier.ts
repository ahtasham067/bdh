import 'server-only';
import { cronBackendAuthorized } from '@/lib/server/cron-auth';
import { courierProvider, CourierError, type CourierProvider, type Tracking } from '@/lib/server/courier';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { authorize, requireAdmin } from '../auth';
import { bookingProblem, codAmountFor, COURIER_MESSAGES, parseBookingFields, type CourierOrder } from '../courier-rules';
import { check, db } from '../data';
import { RecordNotFound, renderJson } from '../http';
import type { ActionContext } from '../router';

// Courier booking from the admin's order page (docs/COURIER.md; added later). Staff with the Orders
// section book an order, see and refresh its tracking, cancel it before pickup, and ask the tariff;
// Vercel Cron refreshes every booked parcel daily. The cash to collect is the order's own total (0 once
// paid online), never what a request says. A booking claims its order first (one active shipment per
// order, enforced by the database), then calls the courier.

interface OrderForCourier extends CourierOrder {
  id: number;
  instructions: string | null;
  users: { name: string | null; email: string | null; phone_number: string | null; address: string | null; disabled_at?: string | null } | null;
  shipping_addresses: { id: number; name: string; email: string | null; phone: string; address: string | null; city: string | null }[];
}

interface ShipmentRow {
  id: number;
  order_id: number;
  provider: string;
  status: string;
  tracking_number: string | null;
  slip_url: string | null;
  cod_amount: string | number;
  weight_grams: number;
  pieces: number;
  destination_city_id: string;
  destination_city_name: string;
  special_instructions: string | null;
  courier_status: string | null;
  courier_status_at: string | null;
  tracking_events: { status: string; at: string | null; detail?: string | null }[];
  delivered: boolean;
  error: string | null;
  sync_failures: number;
  last_synced_at: string | null;
  booked_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

const ORDER_COLUMNS =
  'id, status, payment_status, delivery_charge_pending, delivery_type, total, instructions, users(name, email, phone_number, address, disabled_at), shipping_addresses(id, name, email, phone, address, city)';

const utcNow = () => new Date().toISOString().replace('Z', '');

const STALE_BOOKING = "The last booking didn't finish. Check the courier's portal for this order before booking it again.";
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
    city: { id: row.destination_city_id, name: row.destination_city_name },
    instructions: row.special_instructions,
    courierStatus: row.courier_status,
    courierStatusAt: iso(row.courier_status_at),
    events: row.tracking_events,
    delivered: row.delivered,
    error: row.error,
    lastSyncedAt: iso(row.last_synced_at),
    bookedAt: iso(row.booked_at),
    cancelledAt: iso(row.cancelled_at),
  };
}

const invalid = (problems: string[], code?: string) => renderJson({ message: problems.join(' '), errors: problems, ...(code && { code }) }, 422);

async function staff(ctx: ActionContext, action: 'order.show' | 'order.update'): Promise<Response | null> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), action);
  return null;
}

async function findOrder(rawId: unknown): Promise<OrderForCourier> {
  const rows = check(await db().from('orders').select(ORDER_COLUMNS).eq('id', rubyToI(rawId)).limit(1)) as unknown as OrderForCourier[];
  if (!rows[0]) throw new RecordNotFound(`order ${String(rawId)}`);
  return rows[0];
}

/**
 * A booking still "booking" after 5 minutes never finished (the server stopped mid-call): it is marked
 * failed so the order isn't stuck, with a warning to check the courier's portal before booking again.
 */
async function releaseStaleBooking(orderId: number): Promise<void> {
  check(
    await db()
      .from('shipments')
      .update({ status: 'failed', error: STALE_BOOKING, updated_at: utcNow() })
      .eq('order_id', orderId)
      .eq('status', 'booking')
      .lt('created_at', new Date(Date.now() - 5 * 60_000).toISOString().replace('Z', '')),
  );
}

/** The order's active shipment (booking or booked), else its latest. */
async function latestShipment(orderId: number): Promise<ShipmentRow | null> {
  const rows = check(await db().from('shipments').select('*').eq('order_id', orderId).order('id', { ascending: false }).limit(10)) as ShipmentRow[];
  return rows.find((row) => row.status === 'booked' || row.status === 'booking') ?? rows[0] ?? null;
}

function courierFailure(error: unknown): Response {
  if (error instanceof CourierError) return invalid([error.message], error.kind);
  throw error;
}

// GET /orders/:id/shipment: whether booking is set up, the courier, the order's shipment, the cash to
// collect and why it can't be booked now (if so).
export async function show(ctx: ActionContext): Promise<Response> {
  const denied = await staff(ctx, 'order.show');
  if (denied) return denied;
  const order = await findOrder(ctx.params.id);
  const provider = courierProvider();
  await releaseStaleBooking(order.id);
  const shipment = await latestShipment(order.id);
  return renderJson({
    enabled: provider !== null,
    courier: provider?.label ?? null,
    codAmount: codAmountFor(order),
    problem: provider ? bookingProblem(order) : COURIER_MESSAGES.off,
    shipment: shipment ? shipmentJson(shipment) : null,
  });
}

/** The courier's cities, cached for a week (the list rarely changes). */
async function cityList(provider: CourierProvider) {
  const cached = check(await db().from('courier_cities').select('city_id, name, updated_at').eq('provider', provider.name).order('name')) as {
    city_id: string;
    name: string;
    updated_at: string;
  }[];
  const fresh = cached.length > 0 && Date.now() - new Date(`${cached[0].updated_at}Z`).getTime() < 7 * 24 * 3600 * 1000;
  if (fresh) return cached.map((row) => ({ id: row.city_id, name: row.name }));
  const cities = await provider.cities();
  if (cities.length > 0) {
    check(
      await db()
        .from('courier_cities')
        .upsert(cities.map((city) => ({ provider: provider.name, city_id: city.id, name: city.name, updated_at: utcNow() }))),
    );
  }
  return [...cities].sort((a, b) => a.name.localeCompare(b.name));
}

// GET /courier/cities
export async function cities(ctx: ActionContext): Promise<Response> {
  const denied = await staff(ctx, 'order.update');
  if (denied) return denied;
  const provider = courierProvider();
  if (!provider) return invalid([COURIER_MESSAGES.off], 'off');
  try {
    return renderJson({ cities: await cityList(provider) });
  } catch (error) {
    return courierFailure(error);
  }
}

// POST /orders/:id/shipment { cityId, weightKg, pieces, instructions }
export async function book(ctx: ActionContext): Promise<Response> {
  const denied = await staff(ctx, 'order.update');
  if (denied) return denied;
  const provider = courierProvider();
  if (!provider) return invalid([COURIER_MESSAGES.off], 'off');
  const order = await findOrder(ctx.params.id);
  const problem = bookingProblem(order);
  if (problem) return invalid([problem], 'not_bookable');
  const { fields, problems } = parseBookingFields(ctx.params as Record<string, unknown>);
  if (!fields) return invalid(problems);

  let cityName: string;
  try {
    const city = (await cityList(provider)).find((entry) => entry.id === fields.cityId);
    if (!city) return invalid([COURIER_MESSAGES.city], 'invalid_city');
    cityName = city.name;
  } catch (error) {
    return courierFailure(error);
  }
  const address = [...order.shipping_addresses].sort((a, b) => a.id - b.id)[0];
  const consignee = {
    name: address?.name ?? order.users?.name ?? 'Customer',
    phone: address?.phone ?? order.users?.phone_number ?? '',
    address: [address?.address ?? order.users?.address ?? '', address?.city].filter(Boolean).join(', '),
    // A closed account's email is a placeholder (milestone M0c), never sent to the courier.
    email: address?.email ?? (order.users?.disabled_at ? null : order.users?.email) ?? null,
  };
  const codAmount = codAmountFor(order);
  const admin = await ctx.auth.currentAdmin();
  await releaseStaleBooking(order.id);

  // Claim the order first: a second booking at the same time fails here, before the courier is asked.
  const claimed = await db()
    .from('shipments')
    .insert({
      order_id: order.id,
      provider: provider.name,
      status: 'booking',
      cod_amount: codAmount.toFixed(2),
      weight_grams: fields.weightGrams,
      pieces: fields.pieces,
      destination_city_id: fields.cityId,
      destination_city_name: cityName,
      special_instructions: fields.instructions,
      booked_by: admin?.id ?? null,
    })
    .select('id')
    .single();
  if (claimed.error) {
    if (claimed.error.code === '23505') return invalid([COURIER_MESSAGES.active], 'already_booked');
    throw new Error(`${claimed.error.code} ${claimed.error.message}`);
  }
  const shipmentId = (claimed.data as { id: number }).id;
  try {
    const booking = await provider.book({
      reference: `BDH-${order.id}`,
      consignee,
      cityId: fields.cityId,
      weightGrams: fields.weightGrams,
      pieces: fields.pieces,
      codAmount,
      instructions: fields.instructions,
    });
    check(
      await db()
        .from('shipments')
        .update({
          status: 'booked',
          tracking_number: booking.trackingNumber,
          // Only a web address is kept: the label page links to it.
          slip_url: booking.slipUrl && /^https:\/\/[^\s]{1,990}$/.test(booking.slipUrl) ? booking.slipUrl : null,
          courier_status: 'Booked',
          courier_status_at: utcNow(),
          tracking_events: [{ status: 'Booked', at: new Date().toISOString() }],
          booked_at: utcNow(),
          updated_at: utcNow(),
        })
        .eq('id', shipmentId),
    );
    console.info(`[courier] order ${order.id} booked with ${provider.name}: ${booking.trackingNumber}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    check(
      await db()
        .from('shipments')
        .update({ status: 'failed', error: message.slice(0, 500), updated_at: utcNow() })
        .eq('id', shipmentId),
    );
    console.warn(`[courier] order ${order.id} booking failed: ${message}`);
    return courierFailure(error);
  }
  const shipment = await latestShipment(order.id);
  return renderJson({ shipment: shipment ? shipmentJson(shipment) : null }, 201);
}

async function bookedShipment(orderId: number): Promise<ShipmentRow | null> {
  const shipment = await latestShipment(orderId);
  return shipment?.status === 'booked' && shipment.tracking_number ? shipment : null;
}

/** Saves what the courier says about a parcel. */
async function saveTracking(shipment: ShipmentRow, tracking: Tracking): Promise<void> {
  check(
    await db()
      .from('shipments')
      .update({
        courier_status: tracking.status.slice(0, 100),
        courier_status_at: tracking.at ? tracking.at.replace('Z', '') : utcNow(),
        tracking_events: tracking.events.slice(-50),
        delivered: tracking.delivered,
        sync_failures: 0,
        last_synced_at: utcNow(),
        updated_at: utcNow(),
      })
      .eq('id', shipment.id),
  );
}

// POST /orders/:id/shipment/refresh: asks the courier where the parcel is now.
export async function refresh(ctx: ActionContext): Promise<Response> {
  const denied = await staff(ctx, 'order.update');
  if (denied) return denied;
  const provider = courierProvider();
  if (!provider) return invalid([COURIER_MESSAGES.off], 'off');
  const shipment = await bookedShipment((await findOrder(ctx.params.id)).id);
  if (!shipment) return invalid([COURIER_MESSAGES.notBooked]);
  try {
    await saveTracking(shipment, await provider.track(shipment.tracking_number!));
  } catch (error) {
    return courierFailure(error);
  }
  return renderJson({ shipment: shipmentJson((await latestShipment(shipment.order_id))!) });
}

// POST /orders/:id/shipment/cancel: before pickup only (the courier refuses after).
export async function cancel(ctx: ActionContext): Promise<Response> {
  const denied = await staff(ctx, 'order.update');
  if (denied) return denied;
  const provider = courierProvider();
  if (!provider) return invalid([COURIER_MESSAGES.off], 'off');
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
      .update({ status: 'cancelled', cancelled_at: utcNow(), courier_status: 'Cancelled', courier_status_at: utcNow(), updated_at: utcNow() })
      .eq('id', shipment.id),
  );
  return renderJson({ shipment: shipmentJson((await latestShipment(shipment.order_id))!) });
}

// POST /orders/:id/shipment/tariff { cityId, weightKg }: the courier's charge estimate.
export async function tariff(ctx: ActionContext): Promise<Response> {
  const denied = await staff(ctx, 'order.update');
  if (denied) return denied;
  const provider = courierProvider();
  if (!provider) return invalid([COURIER_MESSAGES.off], 'off');
  const order = await findOrder(ctx.params.id);
  const { fields, problems } = parseBookingFields(ctx.params as Record<string, unknown>);
  if (!fields) return invalid(problems);
  try {
    return renderJson({ amount: await provider.tariff({ cityId: fields.cityId, weightGrams: fields.weightGrams, codAmount: codAmountFor(order) }) });
  } catch (error) {
    return courierFailure(error);
  }
}

// POST /courier/sync (Vercel Cron, x-cron-secret): refreshes booked parcels not yet delivered, the
// longest unchecked first. A failure is counted on the shipment and tried again next time.
export async function sync(ctx: ActionContext): Promise<Response> {
  if (!cronBackendAuthorized(ctx.request)) return renderJson({ error: 'Unauthorized' }, 401);
  const provider = courierProvider();
  if (!provider) return renderJson({ synced: 0, failed: 0, courier: null });
  const rows = check(
    await db()
      .from('shipments')
      .select('*')
      .eq('status', 'booked')
      .eq('delivered', false)
      .eq('provider', provider.name)
      .order('last_synced_at', { ascending: true, nullsFirst: true })
      .limit(50),
  ) as ShipmentRow[];
  let synced = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await saveTracking(row, await provider.track(row.tracking_number!));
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
  console.info(`[courier] sync: ${synced} refreshed, ${failed} failed`);
  return renderJson({ synced, failed, courier: provider.name });
}
