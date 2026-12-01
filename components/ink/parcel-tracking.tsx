import Link from 'next/link';
import { inkLink } from '@/components/ink/button';
import { formatOrderTime } from '@/lib/client/orders';
import { trackHref } from '@/lib/tracking-stages';

// A booked order's parcel, for its customer (`shipment` in the order JSON, only once the shop has booked
// it with the courier; docs/COURIER.md): the courier, the consignment number and where it is.

export interface ParcelShipment {
  courier: string;
  trackingNumber: string;
  status: string | null;
  events: { status: string; at: string | null }[];
}

/** One line: "Leopards Courier · CN 123 · In transit". */
export function parcelLine(shipment: ParcelShipment): string {
  return [shipment.courier, `CN ${shipment.trackingNumber}`, shipment.status].filter(Boolean).join(' · ');
}

export function ParcelTracking({ shipment }: { shipment: ParcelShipment }) {
  return (
    <div className="flex flex-col gap-3 text-[16px]">
      <p className="text-ink-soft">
        Sent with <span className="font-bold text-ink">{shipment.courier}</span>. Consignment number{' '}
        <span className="break-all font-bold text-ink">{shipment.trackingNumber}</span>.
      </p>
      {shipment.events.length > 0 ? (
        <ol aria-label="Parcel tracking" className="flex flex-col gap-1.5 border-l-2 border-line pl-3 text-[15px]">
          {shipment.events.map((event, index) => (
            <li key={`${event.status}-${index}`}>
              <span className="font-bold text-ink">{event.status}</span>
              {event.at ? <span className="text-ink-muted"> · {formatOrderTime(event.at)}</span> : null}
            </li>
          ))}
        </ol>
      ) : (
        shipment.status && <p className="font-bold">{shipment.status}</p>
      )}
      <Link href={trackHref(shipment.trackingNumber)} className={`${inkLink} self-start`}>
        Track your parcel
      </Link>
    </div>
  );
}
