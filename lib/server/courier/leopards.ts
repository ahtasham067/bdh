import 'server-only';
import { CourierError, courierLabel, type CourierProvider } from './types';

// Leopards Courier (docs/COURIER.md). Leopards publishes no API document publicly: it is given to
// merchants with their account. Until it is in, every operation answers that the courier isn't
// connected yet, so nothing is booked by guess. Finishing the adapter: the document's endpoints for
// cities, booking, tracking, cancelling and tariffs, mapped onto CourierProvider, with the errors
// (invalid city, credentials, duplicates) turned into CourierError kinds.

export interface LeopardsConfig {
  apiKey: string;
  apiPassword: string;
  env: 'staging' | 'production';
}

export function leopardsConfig(env: Record<string, string | undefined> = process.env): LeopardsConfig | null {
  const apiKey = env.LEOPARDS_API_KEY?.trim();
  const apiPassword = env.LEOPARDS_API_PASSWORD?.trim();
  const mode = env.LEOPARDS_ENV?.trim();
  if (!apiKey || !apiPassword || (mode !== 'staging' && mode !== 'production')) return null;
  return { apiKey, apiPassword, env: mode };
}

// For the admin (lib/client/errors.ts shows it as it is, so no technical words in it).
export const NOT_CONNECTED = "Leopards isn't connected to the site yet. Book this parcel on the Leopards merchant portal for now.";

export class LeopardsProvider implements CourierProvider {
  readonly name = 'leopards' as const;
  readonly label = courierLabel('leopards');
  constructor(readonly config: LeopardsConfig) {}
  private notConnected(): never {
    throw new CourierError('not_connected', NOT_CONNECTED);
  }
  async cities() {
    return this.notConnected();
  }
  async book() {
    return this.notConnected();
  }
  async track() {
    return this.notConnected();
  }
  async cancel() {
    return this.notConnected();
  }
  async tariff() {
    return this.notConnected();
  }
}
