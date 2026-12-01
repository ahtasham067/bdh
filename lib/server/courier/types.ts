// A courier, as the shop books with it (docs/COURIER.md). One today: Leopards (lib/server/courier/
// leopards.ts, from its eCom Merchant API document v2.0); a mock stands in for it on the test stack.

export interface CourierCity {
  /** The courier's own id for the city: what a booking needs. */
  id: string;
  name: string;
  /** Whether the courier takes parcels from / to the city (null or absent: not said). */
  allowAsOrigin?: boolean | null;
  allowAsDestination?: boolean | null;
  /** The shipment types the courier offers there, by its own names (absent: not said). */
  shipmentTypes?: string[] | null;
}

/** Who sends the parcel: the shop (Outlet 1, lib/store-contact.ts). */
export interface Shipper {
  name: string;
  phone: string;
  email: string;
  address: string;
}

export interface BookingRequest {
  /** The shop's reference on the slip and at the courier ("BDH-1024"): one per order. */
  reference: string;
  consignee: { name: string; phone: string; address: string; email: string | null };
  shipper: Shipper;
  /** The courier's ids for the shop's city and the customer's. */
  originCityId: string;
  cityId: string;
  weightGrams: number;
  pieces: number;
  /** Cash the rider collects, in whole rupees (0 for an order paid online). */
  codAmount: number;
  /** Instructions for the rider (the courier requires some: the order's own, else its reference). */
  instructions: string;
  /** The courier's name for the service (Leopards' shipment_type); null: the courier's default. */
  shipmentType: string | null;
}

export interface Booking {
  /** The consignment number (CN). */
  trackingNumber: string;
  /** The courier's printable slip, when it gives one. */
  slipUrl: string | null;
  /** The courier's own answer, kept on the shipment for reference (it holds no key). */
  raw?: Record<string, unknown> | null;
}

/** A booking the courier already holds for a reference (found after an answer was lost). */
export interface ExistingBooking {
  trackingNumber: string;
  /** The courier's status for it, as it words it (may be empty). */
  status: string;
  /** When it was booked: an ISO time, or a date (YYYY-MM-DD, Pakistan) when the courier gives only that. */
  bookedAt?: string | null;
}

export interface TrackingEvent {
  status: string;
  /** ISO time, when the courier says. */
  at: string | null;
  detail?: string | null;
}

export interface Tracking {
  status: string;
  at: string | null;
  events: TrackingEvent[];
  delivered: boolean;
}

export type CourierErrorKind =
  'invalid_city' | 'auth' | 'timeout' | 'unavailable' | 'duplicate' | 'refused' | 'not_connected' | 'not_cancellable' | 'needs_attention';

/** What went wrong at the courier, for the admin (the message) and the code (the kind). */
export class CourierError extends Error {
  readonly kind: CourierErrorKind;
  constructor(kind: CourierErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** Failures that pass on their own (the courier timed out or was down): an automatic booking tries again. */
export const RETRYABLE_KINDS: readonly CourierErrorKind[] = ['timeout', 'unavailable'];

/** The courier's name for people, by provider: what the admin and the customer read. */
export function courierLabel(provider: string): string {
  return provider === 'leopards' ? 'Leopards Courier' : 'Leopards Courier (test)';
}

export interface CourierProvider {
  readonly name: 'leopards' | 'mock';
  /** For people: "Leopards Courier". */
  readonly label: string;
  cities(): Promise<CourierCity[]>;
  book(request: BookingRequest): Promise<Booking>;
  /** The bookings the courier holds for a reference: how a retry finds a booking whose answer was lost. */
  findByReference(reference: string): Promise<ExistingBooking[]>;
  track(trackingNumber: string): Promise<Tracking>;
  /** Before pickup only. */
  cancel(trackingNumber: string): Promise<void>;
  /** The courier's charge estimate (rupees), when the courier offers one the shop can ask. */
  tariff?(query: { cityId: string; weightGrams: number; codAmount: number }): Promise<number>;
}
