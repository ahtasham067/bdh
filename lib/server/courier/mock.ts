import 'server-only';
import { CourierError, courierLabel, type Booking, type BookingRequest, type CourierCity, type CourierProvider, type Tracking } from './types';

// A stand-in courier for the test stack and local work (COURIER_PROVIDER=mock; refused on Vercel
// production). It keeps its bookings in this server's memory. Test hooks: city "999" is unknown to
// it, a weight over 30 kg is refused, and an instruction containing "[duplicate]" is a duplicate.

const CITIES: CourierCity[] = [
  { id: '1', name: 'Sahiwal' },
  { id: '2', name: 'Lahore' },
  { id: '3', name: 'Karachi' },
  { id: '4', name: 'Islamabad' },
  { id: '5', name: 'Faisalabad' },
  { id: '6', name: 'Multan' },
  { id: '999', name: 'Nowhere (test: unknown to the courier)' },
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
const store = ((globalThis as { __bdhMockCourier?: { shipments: Map<string, MockShipment>; counter: number } }).__bdhMockCourier ??= {
  shipments: new Map(),
  counter: 0,
});
const shipments = store.shipments;

export class MockCourier implements CourierProvider {
  readonly name = 'mock' as const;
  readonly label = courierLabel('mock');

  async cities() {
    return CITIES;
  }

  async book(request: BookingRequest): Promise<Booking> {
    if (!CITIES.some((city) => city.id === request.cityId) || request.cityId === '999') {
      throw new CourierError('invalid_city', 'The courier does not deliver to this city. Choose another city.');
    }
    if (request.weightGrams > 30_000) throw new CourierError('refused', 'The courier refused the booking: parcels are at most 30 kg.');
    if (request.instructions?.includes('[duplicate]')) throw new CourierError('duplicate', 'The courier already has a booking for this reference.');
    store.counter += 1;
    const trackingNumber = `MK${String(Date.now()).slice(-7)}${String(store.counter).padStart(3, '0')}`;
    shipments.set(trackingNumber, { request, bookedAt: Date.now(), cancelled: false, steps: 0 });
    return { trackingNumber, slipUrl: null };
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
