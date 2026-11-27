// A guest's details remembered on this device (after a successful order), so a returning guest
// doesn't type them again. Only this browser keeps them; "Clear saved details" forgets them.

export interface GuestDetails {
  name: string;
  phone: string;
  email: string;
  address: string;
  /** The delivery city last chosen (lib/pakistan-cities.ts); '' for none. */
  city: string;
}

export const GUEST_DETAILS_KEY = 'guestCheckout';

const asText = (value: unknown) => (typeof value === 'string' ? value : '');

export function readGuestDetails(): GuestDetails | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(GUEST_DETAILS_KEY) ?? 'null') as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      name: asText(parsed.name),
      phone: asText(parsed.phone),
      email: asText(parsed.email),
      address: asText(parsed.address),
      city: asText(parsed.city),
    };
  } catch {
    return null;
  }
}

export function saveGuestDetails(details: GuestDetails): void {
  try {
    localStorage.setItem(GUEST_DETAILS_KEY, JSON.stringify(details));
  } catch {
    // Not remembered this time.
  }
}

export function forgetGuestDetails(): void {
  try {
    localStorage.removeItem(GUEST_DETAILS_KEY);
  } catch {
    // Nothing to forget.
  }
}
