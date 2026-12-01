// The delivery pin of an order placed while delivery was priced by distance (before courier delivery):
// Google Maps links for the admin's order page and the rider. Checkout no longer asks for a pin.

export interface LatLng {
  lat: number;
  lng: number;
}

/** "9", "12.4": kilometres as people read them. */
export const formatKm = (km: number) => String(Number(km.toFixed(1)));

/** The pin in Google Maps (for the rider). */
export const googleMapsUrl = (point: LatLng) => `https://www.google.com/maps/search/?api=1&query=${point.lat},${point.lng}`;

/** Directions from the shop to the pin by motorbike. */
export const directionsUrl = (from: LatLng, to: LatLng) =>
  `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&travelmode=two-wheeler`;
