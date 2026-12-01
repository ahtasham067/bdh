import 'server-only';
import {
  CourierError,
  courierLabel,
  type Booking,
  type BookingRequest,
  type CourierCity,
  type CourierProvider,
  type ExistingBooking,
  type Tracking,
} from './types';

// A stand-in courier for the test stack and local work (COURIER_PROVIDER=mock; refused on Vercel
// production). It keeps its bookings in this server's memory and checks a booking as Leopards' document
// describes it (origin, shipper, consignee, shipment type offered in the city). Test hooks: city "999" is
// unknown to it, a weight over 30 kg is refused, and the instructions may hold "[duplicate]" (refused as
// a duplicate), "[timeout]" (booked, but the answer is lost: a retry must find it by its reference) or
// "[unavailable]" (the courier is down for that reference's first try only). Those two are one-off per
// reference for HOOK_WINDOW_MS only: the test stack resets its database (order ids, so references, come
// again) while this server's memory stays.

const HOOK_WINDOW_MS = 30_000;

const ALL_TYPES = ['overnight', 'detain', 'overland'];

const CITIES: CourierCity[] = [
  { id: '1', name: 'Sahiwal', allowAsOrigin: true, allowAsDestination: true, shipmentTypes: ALL_TYPES },
  { id: '2', name: 'Lahore', allowAsOrigin: true, allowAsDestination: true, shipmentTypes: ALL_TYPES },
  { id: '3', name: 'Karachi', allowAsOrigin: true, allowAsDestination: true, shipmentTypes: ALL_TYPES },
  { id: '4', name: 'Islamabad', allowAsOrigin: true, allowAsDestination: true, shipmentTypes: ALL_TYPES },
  { id: '5', name: 'Faisalabad', allowAsOrigin: true, allowAsDestination: true, shipmentTypes: ALL_TYPES },
  { id: '6', name: 'Multan', allowAsOrigin: true, allowAsDestination: true, shipmentTypes: ['overnight'] },
  { id: '999', name: 'Nowhere (test: unknown to the courier)', allowAsOrigin: false, allowAsDestination: true, shipmentTypes: ALL_TYPES },
];

interface MockShipment {
  request: BookingRequest;
  bookedAt: number;
  cancelled: boolean;
  /** Refreshes so far: each one moves the parcel a step along. */
  steps: number;
}

const STEPS = ['Booked', 'Picked up', 'In transit', 'Out for delivery', 'Delivered'];

// On globalThis: each route handler may get its own copy of this module, and booking, refreshing and
// cancelling are different routes.
const store = ((globalThis as { __bdhMockCourier?: { shipments: Map<string, MockShipment>; counter: number; hooks: Map<string, number> } }).__bdhMockCourier ??=
  {
    shipments: new Map(),
    counter: 0,
    hooks: new Map(),
  });
store.hooks ??= new Map();
const shipments = store.shipments;

/** True the first time a hook fires for a reference (again once HOOK_WINDOW_MS has passed). */
function firstTime(hook: string, reference: string): boolean {
  const key = `${hook}:${reference}`;
  const last = store.hooks.get(key);
  if (last !== undefined && Date.now() - last < HOOK_WINDOW_MS) return false;
  store.hooks.set(key, Date.now());
  return true;
}

/** The bookings the mock holds for a reference (tests: never two for one order). */
export function mockBookingsFor(reference: string): string[] {
  return [...shipments.entries()].filter(([, shipment]) => shipment.request.reference === reference).map(([cn]) => cn);
}

export class MockCourier implements CourierProvider {
  readonly name = 'mock' as const;
  readonly label = courierLabel('mock');

  async cities() {
    return CITIES;
  }

  async book(request: BookingRequest): Promise<Booking> {
    const city = CITIES.find((entry) => entry.id === request.cityId);
    if (!city || request.cityId === '999') throw new CourierError('invalid_city', 'The courier does not deliver to this city. Choose another city.');
    if (!CITIES.some((entry) => entry.id === request.originCityId && entry.allowAsOrigin)) {
      throw new CourierError('invalid_city', 'The courier does not collect parcels from the shop’s city.');
    }
    if (request.shipmentType && !city.shipmentTypes?.includes(request.shipmentType)) {
      throw new CourierError('refused', `The courier refused the booking: no ${request.shipmentType} service to ${city.name}.`);
    }
    for (const value of [
      request.shipper.name,
      request.shipper.phone,
      request.shipper.address,
      request.consignee.name,
      request.consignee.phone,
      request.consignee.address,
    ]) {
      if (!value.trim()) throw new CourierError('refused', 'The courier refused the booking: a name, phone or address is missing.');
    }
    if (!request.instructions.trim()) throw new CourierError('refused', 'The courier refused the booking: Special Instructions are required.');
    if (request.weightGrams > 30_000) throw new CourierError('refused', 'The courier refused the booking: parcels are at most 30 kg.');
    if (request.instructions.includes('[duplicate]')) throw new CourierError('duplicate', 'The courier already has a booking for this reference.');
    if (request.instructions.includes('[unavailable]') && firstTime('unavailable', request.reference)) {
      throw new CourierError('unavailable', "Leopards couldn't be reached or gave an answer the site couldn't read.");
    }
    store.counter += 1;
    const trackingNumber = `MK${String(Date.now()).slice(-7)}${String(store.counter).padStart(3, '0')}`;
    shipments.set(trackingNumber, { request, bookedAt: Date.now(), cancelled: false, steps: 0 });
    // Booked at the courier, but the answer never reaches the shop.
    if (request.instructions.includes('[timeout]') && firstTime('timeout', request.reference)) {
      throw new CourierError('timeout', "Leopards didn't answer in time.");
    }
    return { trackingNumber, slipUrl: null, raw: { status: 1, error: 0, track_number: trackingNumber, slip_link: null } };
  }

  async findByReference(reference: string): Promise<ExistingBooking[]> {
    return mockBookingsFor(reference).map((trackingNumber) => {
      const shipment = shipments.get(trackingNumber)!;
      return { trackingNumber, status: shipment.cancelled ? 'Cancelled' : STEPS[shipment.steps], bookedAt: new Date(shipment.bookedAt).toISOString() };
    });
  }

  async track(trackingNumber: string): Promise<Tracking> {
    const shipment = shipments.get(trackingNumber);
    if (!shipment) throw new CourierError('refused', `The courier has no consignment ${trackingNumber}.`);
    if (!shipment.cancelled) shipment.steps = Math.min(shipment.steps + 1, STEPS.length - 1);
    const at = (index: number) => new Date(shipment.bookedAt + index * 60_000).toISOString();
    const events = shipment.cancelled
      ? [
          { status: 'Booked', at: at(0) },
          { status: 'Cancelled', at: at(1) },
        ]
      : STEPS.slice(0, shipment.steps + 1).map((status, index) => ({ status, at: at(index) }));
    const last = events[events.length - 1];
    return { status: last.status, at: last.at, events, delivered: last.status === 'Delivered' };
  }

  async cancel(trackingNumber: string): Promise<void> {
    const shipment = shipments.get(trackingNumber);
    if (!shipment) throw new CourierError('refused', `The courier has no consignment ${trackingNumber}.`);
    if (shipment.steps > 0) throw new CourierError('not_cancellable', 'The parcel has been picked up: it can no longer be cancelled.');
    shipment.cancelled = true;
  }

  async tariff({ weightGrams, codAmount }: { cityId: string; weightGrams: number; codAmount: number }): Promise<number> {
    // ₨150 for the first kg, ₨80 each kg after, plus 1% of the cash collected.
    const kg = Math.max(1, Math.ceil(weightGrams / 1000));
    return 150 + (kg - 1) * 80 + Math.round(codAmount * 0.01);
  }
}
