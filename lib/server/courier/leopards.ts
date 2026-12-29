import 'server-only';
import { envValue } from '@/lib/server/env-value';
import {
  CourierError,
  courierLabel,
  type Booking,
  type BookingRequest,
  type CourierCity,
  type CourierErrorKind,
  type CourierProvider,
  type ExistingBooking,
  type Tracking,
  type TrackingEvent,
} from './types';

// Leopards Courier (docs/COURIER.md), written from its eCom Merchant API document v2.0 and nothing else:
// getAllCities, bookPacket, getShipmentDetailsByOrderID, trackBookedPacket and cancelBookedPackets. Each
// is a POST of JSON to `<base><method>/format/json/` with the key and password in the body, so they never
// sit in a URL or a log. Every call has a timeout. Leopards' tariff call needs a shipment type id the
// document never lists, so this adapter offers no estimate (the order already holds the rate card's).
//
// Nothing here logs: callers log the order id and the outcome's kind only. Leopards' own error text is
// shown to staff, cleaned of anything that looks like a phone number or an email.

export interface LeopardsConfig {
  apiKey: string;
  apiPassword: string;
  env: 'staging' | 'production';
}

/** The settings, or why Leopards isn't connected (names only, never a value). */
export type LeopardsSetup = { ok: true; config: LeopardsConfig } | { ok: false; kind: 'missing' | 'environment'; message: string };

/**
 * Reads LEOPARDS_API_KEY, LEOPARDS_API_PASSWORD and LEOPARDS_ENV, cleaned of pasted spaces, line breaks
 * and surrounding quotes (envValue); LEOPARDS_ENV in any case. Missing credentials come first, then a
 * missing or unknown environment.
 */
export function leopardsSetup(env: Record<string, string | undefined> = process.env): LeopardsSetup {
  const apiKey = envValue(env.LEOPARDS_API_KEY);
  const apiPassword = envValue(env.LEOPARDS_API_PASSWORD);
  const mode = envValue(env.LEOPARDS_ENV)?.toLowerCase();
  const missing = [!apiKey && 'LEOPARDS_API_KEY', !apiPassword && 'LEOPARDS_API_PASSWORD', !mode && 'LEOPARDS_ENV'].filter(
    (name): name is string => typeof name === 'string',
  );
  if (!apiKey || !apiPassword) return { ok: false, kind: 'missing', message: LEOPARDS_MESSAGES.missing(missing) };
  if (mode !== 'staging' && mode !== 'production') return { ok: false, kind: 'environment', message: LEOPARDS_MESSAGES.environment(!mode) };
  return { ok: true, config: { apiKey, apiPassword, env: mode } };
}

export function leopardsConfig(env: Record<string, string | undefined> = process.env): LeopardsConfig | null {
  const setup = leopardsSetup(env);
  return setup.ok ? setup.config : null;
}

/** The document's base URLs. */
export const LEOPARDS_BASE_URLS = {
  staging: 'https://merchantapistaging.leopardscourier.com/api/',
  production: 'https://merchantapi.leopardscourier.com/api/',
} as const;

/** How long each call may take (the document gives none): booking a little longer. */
export const LEOPARDS_TIMEOUT_MS = { book: 15_000, other: 10_000 } as const;

const nameList = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// For the admin (lib/client/errors.ts shows them as they are). The three setup problems say which one it
// is (missing credentials, wrong environment, rejected credentials) and name the variables to fix, never
// a value: they are set in Vercel (Settings, Environment Variables) or .env.local, not in the admin.
export const LEOPARDS_MESSAGES = {
  timeout: "Leopards didn't answer in time.",
  unavailable: "Leopards couldn't be reached or gave an answer the site couldn't read.",
  missing: (names: readonly string[]) =>
    `Missing credentials: ${nameList(names)} ${names.length === 1 ? 'is' : 'are'} not set. Add ${names.length === 1 ? 'it' : 'them'} in Vercel (Settings, Environment Variables) or in .env.local, then redeploy.`,
  environment: (unset: boolean) =>
    `Wrong environment: LEOPARDS_ENV ${unset ? 'is not set' : 'must be production or staging'}. Use production for a live key, staging for a test key, then redeploy.`,
  auth: (env: LeopardsConfig['env']) =>
    env === 'production'
      ? "Rejected credentials: Leopards' live server didn't accept LEOPARDS_API_KEY and LEOPARDS_API_PASSWORD. Copy both again from Leopards' portal (API settings, API management), without quotes, then redeploy. A staging (test) key works only with LEOPARDS_ENV=staging."
      : "Wrong environment or rejected credentials: Leopards' staging (test) server didn't accept the key and password. A live key works only with LEOPARDS_ENV=production: set it, then redeploy.",
  noNumber: "Leopards didn't send a consignment number back.",
  unknownParcel: (cn: string) => `Leopards has no consignment ${cn}.`,
} as const;

type Json = Record<string, unknown>;
type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '');
/** Leopards answers `status` as 1 or "1" when it worked. */
const succeeded = (data: Json) => Number(data.status) === 1;

function flag(value: unknown): boolean | null {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
}

/** Every message in Leopards' `error` (a string, or field → message objects, nested for batches). */
function errorTexts(error: unknown): string[] {
  if (typeof error === 'string') return [error];
  if (Array.isArray(error)) return error.flatMap(errorTexts);
  if (isObject(error)) return Object.values(error).flatMap(errorTexts);
  return [];
}

/**
 * Leopards' error, fit for staff to read: its messages joined, emails and anything that looks like a phone
 * or account number taken out, at most 200 characters. Its "0" / "null" for "no error" give nothing.
 */
export function cleanLeopardsError(error: unknown): string {
  const joined = errorTexts(error)
    .map((entry) => entry.trim())
    .filter((entry) => entry && entry !== '0' && entry.toLowerCase() !== 'null')
    .join('; ')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
    .replace(/\+?\d[\d\s-]{5,}\d/g, '[number]')
    .replace(/\s+/g, ' ')
    .trim();
  return joined.slice(0, 200) || 'no reason given';
}

/** What kind of refusal Leopards' words describe (the document gives no codes). */
function refusalKind(message: string): CourierErrorKind {
  if (/api[\s_-]*key|password|unauthori[sz]ed|credential/i.test(message)) return 'auth';
  if (/duplicate|already\s+(been\s+)?booked|already\s+exists/i.test(message)) return 'duplicate';
  if (/city/i.test(message)) return 'invalid_city';
  return 'refused';
}

function refusal(error: unknown, lead: string, env: LeopardsConfig['env']): CourierError {
  const message = cleanLeopardsError(error);
  const kind = refusalKind(message);
  return new CourierError(kind, kind === 'auth' ? LEOPARDS_MESSAGES.auth(env) : `${lead}: ${message}`);
}

function timedOut(error: unknown): boolean {
  const name = (value: unknown) => (isObject(value) || value instanceof Error ? String((value as { name?: unknown }).name ?? '') : '');
  return ['TimeoutError', 'AbortError'].includes(name(error)) || ['TimeoutError', 'AbortError'].includes(name((error as { cause?: unknown })?.cause));
}

/**
 * Leopards' activity time as ISO: "yyyy-mm-dd H:i:s" (Pakistan time; the push document's format), or a
 * date with a separate time. A date alone gives null, so no time is made up.
 */
export function leopardsTime(date: unknown, time?: unknown): string | null {
  const day = text(date);
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(day);
  if (!match) return null;
  const clock = match[4] !== undefined ? match.slice(4, 7) : /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text(time))?.slice(1, 4);
  if (!clock) return null;
  const [hh, mm, ss] = clock;
  const parsed = new Date(`${match[1]}-${match[2]}-${match[3]}T${hh.padStart(2, '0')}:${mm}:${ss ?? '00'}+05:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** A city id as the document shows it: an integer when it is one. */
const cityParam = (id: string): string | number => (/^\d{1,15}$/.test(id) ? Number(id) : id);

/** Delivered to the customer: the document's "Delivered" (push code DV); not "Delivered to Warehouse/Vendor". */
export const leopardsDelivered = (status: string) => /^(delivered|dv)$/i.test(status.trim());

export class LeopardsProvider implements CourierProvider {
  readonly name = 'leopards' as const;
  readonly label = courierLabel('leopards');
  private readonly fetcher: Fetcher;

  constructor(
    readonly config: LeopardsConfig,
    fetcher?: Fetcher,
  ) {
    this.fetcher = fetcher ?? ((input, init) => fetch(input, init));
  }

  /** One call: POST JSON, the key and password in the body, a timeout; the answer's object, unchecked. */
  private async call(method: string, body: Json, timeoutMs: number): Promise<Json> {
    const url = `${LEOPARDS_BASE_URLS[this.config.env]}${method}/format/json/`;
    let ok: boolean;
    let data: unknown;
    try {
      const response = await this.fetcher(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ api_key: this.config.apiKey, api_password: this.config.apiPassword, ...body }),
        signal: AbortSignal.timeout(timeoutMs),
        cache: 'no-store',
      });
      if (response.status === 401 || response.status === 403) throw new CourierError('auth', LEOPARDS_MESSAGES.auth(this.config.env));
      if (response.status >= 500) throw new CourierError('unavailable', LEOPARDS_MESSAGES.unavailable);
      ok = response.ok;
      data = await response.json().catch((error: unknown) => {
        if (timedOut(error)) throw error;
        return null;
      });
    } catch (error) {
      if (error instanceof CourierError) throw error;
      throw new CourierError(timedOut(error) ? 'timeout' : 'unavailable', timedOut(error) ? LEOPARDS_MESSAGES.timeout : LEOPARDS_MESSAGES.unavailable);
    }
    if (!isObject(data)) throw new CourierError('unavailable', LEOPARDS_MESSAGES.unavailable);
    if (!ok && !succeeded(data)) throw refusal(data.error, 'Leopards refused it', this.config.env);
    return data;
  }

  async cities(): Promise<CourierCity[]> {
    const data = await this.call('getAllCities', {}, LEOPARDS_TIMEOUT_MS.other);
    if (!succeeded(data)) throw refusal(data.error, "Leopards didn't send its city list", this.config.env);
    const list = Array.isArray(data.city_list) ? data.city_list : [];
    return list.flatMap((item): CourierCity[] => {
      if (!isObject(item)) return [];
      const id = text(item.id);
      const name = text(item.name).slice(0, 100);
      if (!/^[A-Za-z0-9_-]{1,20}$/.test(id) || !name) return [];
      const types = Array.isArray(item.shipment_type) ? item.shipment_type.map(text).filter(Boolean) : null;
      return [{ id, name, allowAsOrigin: flag(item.allow_as_origin), allowAsDestination: flag(item.allow_as_destination), shipmentTypes: types }];
    });
  }

  async book(request: BookingRequest): Promise<Booking> {
    const data = await this.call(
      'bookPacket',
      {
        booked_packet_weight: Math.round(request.weightGrams),
        booked_packet_no_piece: request.pieces,
        booked_packet_collect_amount: Math.round(request.codAmount),
        booked_packet_order_id: request.reference,
        origin_city: cityParam(request.originCityId),
        destination_city: cityParam(request.cityId),
        shipment_name_eng: request.shipper.name,
        shipment_email: request.shipper.email,
        shipment_phone: request.shipper.phone,
        shipment_address: request.shipper.address,
        consignment_name_eng: request.consignee.name,
        consignment_phone: request.consignee.phone,
        consignment_address: request.consignee.address,
        ...(request.consignee.email ? { consignment_email: request.consignee.email } : {}),
        special_instructions: request.instructions,
        // Left out, Leopards books its default ("overnight").
        ...(request.shipmentType ? { shipment_type: request.shipmentType } : {}),
      },
      LEOPARDS_TIMEOUT_MS.book,
    );
    if (!succeeded(data)) throw refusal(data.error, 'Leopards refused the booking', this.config.env);
    const trackingNumber = text(data.track_number);
    // Booked, but no number came back: a retry finds it by the order's reference.
    if (!trackingNumber) throw new CourierError('unavailable', LEOPARDS_MESSAGES.noNumber);
    const slip = text(data.slip_link);
    return { trackingNumber, slipUrl: slip || null, raw: data };
  }

  async findByReference(reference: string): Promise<ExistingBooking[]> {
    const data = await this.call('getShipmentDetailsByOrderID', { shipment_order_id: [reference] }, LEOPARDS_TIMEOUT_MS.other);
    if (!succeeded(data)) {
      const message = cleanLeopardsError(data.error);
      // "Nothing booked for it" is the answer a first try expects; any other error leaves it unknown.
      if (/not\s+found|no\s+(record|data|shipment|packet|order)|does\s*n[o']t\s+exist/i.test(message)) return [];
      throw new CourierError('unavailable', `Leopards couldn't say whether this order is booked already: ${message}`);
    }
    const rows = Array.isArray(data.data) ? data.data : [];
    return rows.flatMap((row): ExistingBooking[] => {
      if (!isObject(row) || text(row.booked_packet_order_id) !== reference) return [];
      const trackingNumber = text(row.track_number);
      const day = /^(\d{4})[/-](\d{2})[/-](\d{2})/.exec(text(row.booking_date));
      return trackingNumber ? [{ trackingNumber, status: text(row.booked_packet_status), bookedAt: day ? `${day[1]}-${day[2]}-${day[3]}` : null }] : [];
    });
  }

  async track(trackingNumber: string): Promise<Tracking> {
    const data = await this.call('trackBookedPacket', { track_numbers: trackingNumber }, LEOPARDS_TIMEOUT_MS.other);
    if (!succeeded(data)) throw refusal(data.error, "Leopards didn't send the tracking", this.config.env);
    const list = (Array.isArray(data.packet_list) ? data.packet_list : Array.isArray(data.packetList) ? data.packetList : []).filter(isObject);
    const packet = list.find((entry) => text(entry.track_number) === trackingNumber) ?? list[0];
    if (!packet) throw new CourierError('refused', LEOPARDS_MESSAGES.unknownParcel(trackingNumber));
    const details = [packet['Tracking Detail'], packet.TrackingDetail, packet.tracking_detail].find(Array.isArray) as unknown[] | undefined;
    const events: TrackingEvent[] = (details ?? []).filter(isObject).flatMap((entry) => {
      // The document spells it "Staus" in JSON and "Status" in XML; the receiver's name is left out.
      const status = text(entry.Staus) || text(entry.Status) || text(entry.status);
      if (!status) return [];
      const reason = text(entry.Reason) || text(entry.reason);
      return [
        {
          status: status.slice(0, 100),
          at: leopardsTime(entry['Activity Date'] ?? entry.Activity_Date, entry.Activity_Time),
          detail: reason ? reason.slice(0, 200) : null,
        },
      ];
    });
    if (events.every((event) => event.at)) events.sort((a, b) => a.at!.localeCompare(b.at!));
    const status = text(packet.booked_packet_status) || events[events.length - 1]?.status || 'Booked';
    const at = leopardsTime(packet.activity_date ?? packet.acitivity_date) ?? events[events.length - 1]?.at ?? null;
    return { status: status.slice(0, 100), at, events, delivered: leopardsDelivered(status) };
  }

  async cancel(trackingNumber: string): Promise<void> {
    const data = await this.call('cancelBookedPackets', { cn_numbers: trackingNumber }, LEOPARDS_TIMEOUT_MS.other);
    if (succeeded(data)) return;
    const message = cleanLeopardsError(data.error);
    throw new CourierError(
      refusalKind(message) === 'auth' ? 'auth' : 'not_cancellable',
      refusalKind(message) === 'auth' ? LEOPARDS_MESSAGES.auth(this.config.env) : `Leopards didn't cancel it: ${message}`,
    );
  }
}
