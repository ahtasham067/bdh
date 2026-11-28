import { courierService, type CourierServiceCode } from '@/lib/courier-rate-card';

// When an order can be booked with the courier, and the cash the rider collects (docs/COURIER.md).
// Pure, so the rules are tested on their own (lib/server/backend/__tests__/courier-rules.test.ts).

export interface CourierOrder {
  status: string;
  payment_status: string | null;
  delivery_charge_pending: boolean | null;
  total: string | number;
  /** 'pickup': collected from the shop, never sent by courier (20261125000003). */
  delivery_type?: string | null;
}

export const COURIER_MESSAGES = {
  off: "Courier booking isn't set up on this site yet.",
  closed: 'This order is delivered or cancelled, so it is not booked.',
  pickup: 'This order is collected from the shop. Change it to a delivery first to send it by courier.',
  chargePending: "Set the delivery charge first: the cash the rider collects isn't known yet.",
  unpaid: "This order is paid online and isn't paid yet: book it once it is.",
  active: 'This order is already booked with the courier.',
  noShipment: 'This order has no courier booking.',
  city: "Choose the city from the courier's list.",
  weight: 'Enter the weight in kg, from 0.01 to 100.',
  pieces: 'Enter the number of parcels, from 1 to 100.',
  instructions: 'Keep the instructions to 250 characters.',
  service: 'Choose Express, Economy or Overland.',
  notBooked: 'Only a booked shipment can be cancelled or refreshed.',
  nothingToRetry: 'There is no failed booking to try again. Book the order instead.',
  noTariff: "The courier gives no charge estimate here. The order's delivery charge comes from the rate card.",
} as const;

/** Why the order can't be booked now, or null. */
export function bookingProblem(order: CourierOrder): string | null {
  if (['delivered', 'cancelled'].includes(order.status)) return COURIER_MESSAGES.closed;
  if (order.delivery_type === 'pickup') return COURIER_MESSAGES.pickup;
  if (order.delivery_charge_pending) return COURIER_MESSAGES.chargePending;
  if (order.payment_status && order.payment_status !== 'paid') return COURIER_MESSAGES.unpaid;
  return null;
}

/** The cash to collect: the order's total, or nothing when it was paid online. Never from the request. */
export function codAmountFor(order: CourierOrder): number {
  return order.payment_status === 'paid' ? 0 : Number(order.total);
}

export interface BookingFields {
  cityId: string;
  weightGrams: number;
  pieces: number;
  instructions: string | null;
  /** The service to book (absent: the one the order was charged for). */
  service?: CourierServiceCode;
}

/** A booking form's fields (weight in kg), checked; the problems in words. */
export function parseBookingFields(params: Record<string, unknown>): { fields: BookingFields | null; problems: string[] } {
  const problems: string[] = [];
  const cityId = typeof params.cityId === 'string' || typeof params.cityId === 'number' ? String(params.cityId).trim() : '';
  if (!/^[A-Za-z0-9_-]{1,20}$/.test(cityId)) problems.push(COURIER_MESSAGES.city);
  const kg = Number(typeof params.weightKg === 'string' ? params.weightKg.trim() : params.weightKg);
  const weightGrams = Math.round(kg * 1000);
  if (!Number.isFinite(kg) || weightGrams < 10 || weightGrams > 100_000) problems.push(COURIER_MESSAGES.weight);
  const pieces = Number(params.pieces ?? 1);
  if (!Number.isInteger(pieces) || pieces < 1 || pieces > 100) problems.push(COURIER_MESSAGES.pieces);
  const instructions = typeof params.instructions === 'string' ? params.instructions.trim() : '';
  if (instructions.length > 250) problems.push(COURIER_MESSAGES.instructions);
  const rawService = typeof params.service === 'string' ? params.service.trim() : '';
  const service = rawService ? courierService(rawService)?.code : undefined;
  if (rawService && !service) problems.push(COURIER_MESSAGES.service);
  return problems.length > 0
    ? { fields: null, problems }
    : { fields: { cityId, weightGrams, pieces, instructions: instructions || null, ...(service && { service }) }, problems };
}
