import 'server-only';

// Place search for the checkout's delivery location (added after the port): Google Places API (New),
// asked from the server so the server key (GOOGLE_MAPS_SERVER_API_KEY, also used for road distances)
// never reaches the browser. Autocomplete suggests places in Pakistan as the customer types; details
// give the chosen one's location, address and city. Without the key both answer `enabled: false` and the checkout keeps its map pin picker.
// GOOGLE_PLACES_API_BASE points the test stack at a mock.

export interface PlaceSuggestion {
  placeId: string;
  /** "Farid Town, Sahiwal, Pakistan". */
  label: string;
  main: string;
  secondary: string;
}

export interface PlaceDetails {
  placeId: string;
  /** The address Google gives it. */
  address: string;
  /** Its town or city ("Sahiwal"), when Google names one. */
  city: string | null;
  lat: number;
  lng: number;
}

const MAX_INPUT = 100;
const TIMEOUT_MS = 6000;
/** A session token: letters, digits, dashes (the browser makes one per search). */
const SESSION = /^[A-Za-z0-9-]{8,64}$/;
/** Google's place ids: letters, digits, dashes and underscores. */
const PLACE_ID = /^[A-Za-z0-9_-]{8,300}$/;

const key = () => process.env.GOOGLE_MAPS_SERVER_API_KEY?.trim() || '';
const base = () => (process.env.GOOGLE_PLACES_API_BASE?.trim() || 'https://places.googleapis.com').replace(/\/+$/, '');

export function placesEnabled(): boolean {
  return key() !== '';
}

async function google(path: string, init: RequestInit & { fieldMask?: string }): Promise<unknown> {
  const headers: Record<string, string> = { 'X-Goog-Api-Key': key(), 'Content-Type': 'application/json' };
  if (init.fieldMask) headers['X-Goog-FieldMask'] = init.fieldMask;
  const response = await fetch(`${base()}${path}`, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
  if (!response.ok) throw new Error(`places ${response.status}`);
  return response.json();
}

const textOf = (value: unknown): string =>
  value && typeof value === 'object' && typeof (value as { text?: unknown }).text === 'string' ? (value as { text: string }).text : '';

/** Places in Pakistan matching what was typed (2 characters or more); [] when nothing matches. */
export async function suggestPlaces(input: string, session: string | null): Promise<PlaceSuggestion[]> {
  const text = input.trim().slice(0, MAX_INPUT);
  if (text.length < 2) return [];
  const data = (await google('/v1/places:autocomplete', {
    method: 'POST',
    body: JSON.stringify({ input: text, includedRegionCodes: ['pk'], languageCode: 'en', ...(session && SESSION.test(session) && { sessionToken: session }) }),
  })) as { suggestions?: { placePrediction?: Record<string, unknown> }[] };
  return (data.suggestions ?? [])
    .map((entry) => entry.placePrediction)
    .filter((prediction): prediction is Record<string, unknown> => Boolean(prediction) && typeof prediction?.placeId === 'string')
    .slice(0, 8)
    .map((prediction) => {
      const format = (prediction.structuredFormat ?? {}) as Record<string, unknown>;
      return { placeId: String(prediction.placeId), label: textOf(prediction.text), main: textOf(format.mainText), secondary: textOf(format.secondaryText) };
    });
}

/** A place's location, address and city; null for an id that isn't a place. */
export async function placeDetails(placeId: string, session: string | null): Promise<PlaceDetails | null> {
  if (!PLACE_ID.test(placeId)) return null;
  const query = session && SESSION.test(session) ? `?sessionToken=${encodeURIComponent(session)}` : '';
  const data = (await google(`/v1/places/${encodeURIComponent(placeId)}${query}`, {
    method: 'GET',
    fieldMask: 'id,formattedAddress,location,addressComponents',
  })) as {
    id?: string;
    formattedAddress?: string;
    location?: { latitude?: number; longitude?: number };
    addressComponents?: { longText?: string; types?: string[] }[];
  };
  const lat = Number(data.location?.latitude);
  const lng = Number(data.location?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const component = (type: string) => data.addressComponents?.find((entry) => entry.types?.includes(type))?.longText ?? null;
  return {
    placeId: data.id ?? placeId,
    address: (data.formattedAddress ?? '').slice(0, 300),
    city: component('locality') ?? component('administrative_area_level_2'),
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
  };
}
