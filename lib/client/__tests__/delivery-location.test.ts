import { directionsUrl, formatKm, googleMapsUrl } from '../delivery-location';

// An order placed while delivery was priced by distance keeps its pin: the admin's order page and the
// rider message link to it.

test('Google Maps links for the rider', () => {
  expect(googleMapsUrl({ lat: 30.67, lng: 73.08 })).toBe('https://www.google.com/maps/search/?api=1&query=30.67,73.08');
  expect(directionsUrl({ lat: 30.65, lng: 73.14 }, { lat: 30.67, lng: 73.08 })).toBe(
    'https://www.google.com/maps/dir/?api=1&origin=30.65,73.14&destination=30.67,73.08&travelmode=two-wheeler',
  );
});

test('kilometres as people read them', () => {
  expect(formatKm(9)).toBe('9');
  expect(formatKm(12.44)).toBe('12.4');
});
