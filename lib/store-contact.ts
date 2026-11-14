/**
 * The store's contact details, outlets and opening hours: the one place they are written. The header,
 * footer, contact page, checkout, product page and structured data all read them from here.
 *
 * TODO(BDH): the outlets' street addresses and map pins, and the opening hours, are placeholders
 * until the shop's real details are known.
 */

/** TODO(BDH): the shop's map pin. A placeholder in the centre of Sahiwal until then. */
const PIN = { lat: 30.6682, lng: 73.1114 } as const;

const mapsSearch = (query: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

/** The shop on Google Maps: a search for it (its listings), until the listing's own link is known. */
const MAPS_SEARCH = mapsSearch('Bharawan Di Hatti Sahiwal');

export interface StoreOutlet {
  /** "Outlet 1". */
  name: string;
  /** The bazaar it is in: "Urdu Bazaar". */
  area: string;
  /** Its Google Maps link (a search for it until each outlet's pin is known). */
  mapsUrl: string;
}

/** The shop's three outlets, all in Sahiwal. TODO(BDH): each outlet's street address and map pin. */
export const STORE_OUTLETS: readonly StoreOutlet[] = [
  { name: 'Outlet 1', area: 'Urdu Bazaar', mapsUrl: mapsSearch('Urdu Bazaar Sahiwal') },
  { name: 'Outlet 2', area: 'Pak Pattan Bazaar', mapsUrl: mapsSearch('Pak Pattan Bazaar Sahiwal') },
  { name: 'Outlet 3', area: 'Sadar Bazaar', mapsUrl: mapsSearch('Sadar Bazaar Sahiwal') },
];

/** "Outlet 1, Urdu Bazaar": one outlet in a line. */
export const outletLine = (outlet: StoreOutlet) => `${outlet.name}, ${outlet.area}`;

/** "Urdu Bazaar, Pak Pattan Bazaar and Sadar Bazaar": where the outlets are, in a sentence. */
export function outletAreas(): string {
  const areas = STORE_OUTLETS.map((outlet) => outlet.area);
  return areas.length > 1 ? `${areas.slice(0, -1).join(', ')} and ${areas[areas.length - 1]}` : areas.join('');
}

export const STORE_CONTACT = {
  // The shop's phone and WhatsApp number (display, tel: link and wa.me link).
  phoneDisplay: '0326 7888 628',
  phoneHref: 'tel:+923267888628',
  whatsappUrl: 'https://wa.me/923267888628',
  /** Directions to the shop: its listings on Google Maps (three outlets). */
  directionsUrl: MAPS_SEARCH,
  /** The Google review link (Google Business Profile → Ask for reviews): the footer's "Rate us on Google". */
  reviewUrl: 'https://g.page/r/CUFxwfNsrocQEAE/review',
  /** The shop's Google Maps listing, for the structured data's sameAs. */
  mapsUrl: MAPS_SEARCH,
  shortAddress: 'Sahiwal, Punjab',
  /** The outlets (STORE_OUTLETS). */
  outlets: STORE_OUTLETS,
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

/** The shop's map pin: where delivery maps open until Settings hold the shop's location, and the structured data's geo. */
export const STORE_PIN = PIN;
