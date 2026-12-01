import { formatCurrency } from '@/lib/currency';
import { directionsUrl, formatKm, googleMapsUrl, type LatLng } from '@/lib/client/delivery-location';
import { deliveryOptionLabel, type DeliveryOption } from '@/lib/delivery-type';

// The delivery details of an order as a WhatsApp message for the rider (admin order page: "Share on
// WhatsApp" and "Copy message"). Plain text with links WhatsApp makes clickable: an older order's pin as
// the same Google Maps link the order page shows, else a Google Maps search for the address and city.

export interface RiderOrder {
  id: number | string;
  total: number;
  paymentMethod: string;
  /** Already formatted for people ("Tomorrow, 3:00 – 4:00 PM"). */
  deliverySlot: string;
  shippingAddress: { name: string; phone: string; address: string | null; city: string | null; zipCode: string | null } | null;
  deliveryLocation?: { latitude: number; longitude: number; distanceKm: number | null; distanceSource?: string | null } | null;
  /** The shop hasn't set the delivery charge yet (outside the delivery area). */
  deliveryChargePending?: boolean;
  /** Normal or urgent delivery, within or outside the city, and the place searched for (newer orders). */
  deliveryOption?: DeliveryOption | null;
  deliveryZone?: 'within' | 'outside' | null;
  deliveryPlace?: string | null;
  /** The customer's instructions ("call before coming"), when they gave any. */
  instructions?: string | null;
  /** An online payment (PayFast): its status; absent for cash on delivery. */
  payment?: { status: string } | null;
  items: { name: string; quantity: number; purchase: 'single' | 'pack' | 'bulk'; packSize: number | null; color: string | null }[];
}

/** The full address on one line. */
export function fullAddress(address: NonNullable<RiderOrder['shippingAddress']>): string {
  return [address.address, address.city, address.zipCode].filter((part) => part && part.trim()).join(', ');
}

/** The customer's location: the order's pin, or else a Google Maps search for the address. */
export function locationLink(order: RiderOrder): string | null {
  if (order.deliveryLocation) return googleMapsUrl({ lat: order.deliveryLocation.latitude, lng: order.deliveryLocation.longitude });
  if (order.shippingAddress) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress(order.shippingAddress))}`;
  return null;
}

export function riderMessage(order: RiderOrder, shop: LatLng): string {
  const lines = [`*Delivery: order #${order.id}*`];
  const address = order.shippingAddress;
  if (address) {
    lines.push(`Customer: ${address.name}`, `Phone: ${address.phone}`, `Address: ${fullAddress(address)}`);
  }
  if (order.deliveryPlace) lines.push(`Area: ${order.deliveryPlace}`);
  const location = locationLink(order);
  if (location) lines.push(`Location: ${location}`);
  if (order.deliveryLocation) {
    const pin = { lat: order.deliveryLocation.latitude, lng: order.deliveryLocation.longitude };
    lines.push(`Directions from the shop: ${directionsUrl(shop, pin)}`);
    if (order.deliveryLocation.distanceKm !== null) {
      const how = order.deliveryLocation.distanceSource === 'straight' ? 'in a straight line' : 'by road';
      lines.push(`Distance: ${formatKm(order.deliveryLocation.distanceKm)} km ${how}`);
    }
  }
  if (order.deliveryOption) {
    const zone = order.deliveryZone === 'within' ? ', within the city' : order.deliveryZone === 'outside' ? ', outside the city' : '';
    lines.push(`Delivery: ${deliveryOptionLabel(order.deliveryOption)}${zone}`);
  }
  lines.push(`Delivery time: ${order.deliverySlot}`);
  if (order.instructions) lines.push(`Instructions: ${order.instructions}`);
  lines.push('', 'Items:');
  for (const item of order.items) {
    const pack = item.purchase === 'pack' && item.packSize ? ` (pack of ${item.packSize})` : '';
    const color = item.color && !item.name.includes(item.color) ? `, ${item.color}` : '';
    lines.push(`- ${item.quantity} × ${item.name}${color}${pack}`);
  }
  lines.push('');
  // Cash to collect, or nothing to collect once paid online; an online order not (yet) paid is said so.
  if (order.deliveryChargePending) lines.push(`Collect: ${formatCurrency(order.total)} + delivery charge (TO BE CONFIRMED by the shop)`);
  else if (order.paymentMethod === 'cod') lines.push(`Collect: ${formatCurrency(order.total)} (cash on delivery)`);
  else if (order.payment && order.payment.status !== 'paid') lines.push(`Total: ${formatCurrency(order.total)} (NOT PAID YET: do not deliver)`);
  else lines.push(`Total: ${formatCurrency(order.total)} (${order.payment ? 'paid online' : 'already paid'})`);
  return lines.join('\n');
}

/** Opens WhatsApp with the message, to pick the rider's chat. */
export const whatsappShareUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
