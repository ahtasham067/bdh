// A courier, as the shop books with it (docs/COURIER.md). One today: Leopards (its adapter is finished
// once its API document is in); a mock stands in for it on the test stack.

export interface CourierCity {
  /** The courier's own id for the city: what a booking needs. */
  id: string;
  name: string;
}

export interface BookingRequest {
  /** The shop's reference on the slip ("BDH-1024"). */
  reference: string;
  consignee: { name: string; phone: string; address: string; email: string | null };
  cityId: string;
  weightGrams: number;
  pieces: number;
  /** Cash the rider collects (0 for an order paid online). */
  codAmount: number;
  instructions: string | null;
}

export interface Booking {
  /** The consignment number (CN). */
  trackingNumber: string;
  /** The courier's printable slip, when it gives one. */
  slipUrl: string | null;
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

export type CourierErrorKind = 'invalid_city' | 'auth' | 'timeout' | 'duplicate' | 'refused' | 'not_connected' | 'not_cancellable';

/** What went wrong at the courier, for the admin (the message) and the code (the kind). */
export class CourierError extends Error {
  readonly kind: CourierErrorKind;
  constructor(kind: CourierErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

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
  track(trackingNumber: string): Promise<Tracking>;
  /** Before pickup only. */
  cancel(trackingNumber: string): Promise<void>;
  /** The courier's charge estimate (rupees). */
  tariff(query: { cityId: string; weightGrams: number; codAmount: number }): Promise<number>;
}
