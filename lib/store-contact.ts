/**
 * The store's contact details and opening hours: the one place they are written. The header, footer,
 * contact page, checkout, product page and structured data all read them from here.
 *
 * TODO(BDH): every value below is a placeholder until the shop's real details are known: the phone
 * and WhatsApp number, the address, the opening hours, the map pin and the Google links.
 */

/** TODO(BDH): the shop's map pin. A placeholder in the centre of Sahiwal until then. */
const PIN = { lat: 30.6682, lng: 73.1114 } as const;

/** TODO(BDH): the shop's Google Maps listing; a search for it until then. */
const MAPS_SEARCH = 'https://www.google.com/maps/search/?api=1&query=Bharawan+Di+Hatti+Sahiwal';

export const STORE_CONTACT = {
  // TODO(BDH): the shop's phone and WhatsApp number (display, tel: link and wa.me link).
  phoneDisplay: '+92 300 0000000',
  phoneHref: 'tel:+923000000000',
  whatsappUrl: 'https://wa.me/923000000000',
  directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${PIN.lat},${PIN.lng}`,
  /** The Google review link (Google Business Profile → Ask for reviews): the footer's "Rate us on Google". */
  reviewUrl: 'https://g.page/r/CUFxwfNsrocQEAE/review',
  /** The shop's Google Maps listing, for the structured data's sameAs. */
  mapsUrl: MAPS_SEARCH,
  // TODO(BDH): the shop's address.
  shortAddress: 'Sahiwal, Punjab',
  addressLines: ['Street address (to be added)', 'Sahiwal, Punjab'],
  // TODO(BDH): the shop's opening hours (a template until then).
  hours: [
    { label: 'Saturday to Thursday', value: '8:00 AM – 9:00 PM' },
    { label: 'Friday morning', value: '8:00 – 11:00 AM' },
    { label: 'Friday evening', value: '3:00 – 9:00 PM' },
  ],
  hoursNote: 'Closed on Friday from 11:00 AM to 3:00 PM.',
  /** The same opening hours for structured data (24-hour times): change them together with `hours`. */
  schedule: [
    { days: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'], opens: '08:00', closes: '21:00' },
    { days: ['Friday'], opens: '08:00', closes: '11:00' },
    { days: ['Friday'], opens: '15:00', closes: '21:00' },
  ],
} as const;

/** The shop's map pin (the directions link's destination): where delivery maps open until Settings hold the shop's location. */
export const STORE_PIN = PIN;
