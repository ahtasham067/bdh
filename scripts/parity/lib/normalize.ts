import type { Recording } from './types.ts';

export interface NormalizeOptions {
  /** Epoch ms; timestamps after this were produced during the run, not by the seed. */
  seedCutoff: number;
  maxSeedBlobId: number;
  /** Direct image URLs written by the new backend, mapped back to the seeded blob they replace. */
  imageUrlToBlob?: Map<string, number>;
}

const RAILS_BLOB_URL =
  /https?:\/\/[^\s"',<>]+?\/rails\/active_storage\/(?:blobs|representations)\/(?:redirect\/|proxy\/)?([A-Za-z0-9+%=_-]+)--[0-9a-f]+\/[^\s"',<>]*/g;
const CLOUDINARY_URL = /https?:\/\/res(?:-\d+)?\.cloudinary\.com\/[^\s"',<>]+/g;
const DATETIME = /(?<!\d)(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g;
const DATE = /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g;
const MONTH = /^\d{4}-\d{2}$/;
const HTTP_DATE = /(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT/g;
const GUEST_EMAIL = /guest_(\d{10})@phoneorder\.local/g;

/** Blob id encoded in a Rails signed id (`base64({"_rails":{"data":<id>,...}})--digest`). */
export function blobIdFromSignedId(signedId: string): number | undefined {
  try {
    const decoded = JSON.parse(Buffer.from(decodeURIComponent(signedId), 'base64').toString('utf8')) as {
      _rails?: { data?: unknown };
    };
    const id = decoded._rails?.data;
    return typeof id === 'number' ? id : undefined;
  } catch {
    return undefined;
  }
}

function imageToken(blobId: number | undefined, options: NormalizeOptions): string {
  return blobId !== undefined && blobId <= options.maxSeedBlobId ? `<image:blob:${blobId}>` : '<image:new>';
}

export function normalizeString(value: string, options: NormalizeOptions): string {
  let out = value.replace(RAILS_BLOB_URL, (_, signedId: string) => imageToken(blobIdFromSignedId(signedId), options));
  out = out.replace(CLOUDINARY_URL, (url) => {
    const blobId = options.imageUrlToBlob?.get(url) ?? options.imageUrlToBlob?.get(url.split('?')[0]);
    return imageToken(blobId, options);
  });
  out = out.replace(DATETIME, (match, date: string, time: string, fraction: string | undefined, zone: string | undefined) => {
    const parsed = Date.parse(`${date}T${time}${zone === undefined ? 'Z' : zone}`);
    if (Number.isNaN(parsed) || parsed < options.seedCutoff) return match;
    const precision = fraction ? `ms${fraction.length - 1}` : 's';
    const zoneKind = zone === undefined ? 'local' : zone === 'Z' ? 'Z' : 'offset';
    return `<now:${precision}:${zoneKind}>`;
  });
  out = out.replace(DATE, (match) => (Date.parse(`${match}T00:00:00Z`) >= options.seedCutoff ? '<date>' : match));
  // Cookie Expires attributes.
  out = out.replace(HTTP_DATE, (match) => (Date.parse(match) >= options.seedCutoff ? '<now:http-date>' : match));
  if (MONTH.test(out) && Date.parse(`${out}-01T00:00:00Z`) >= options.seedCutoff) out = '<month>';
  out = out.replace(GUEST_EMAIL, (match, epoch: string) =>
    Number(epoch) * 1000 >= options.seedCutoff ? 'guest_<epoch>@phoneorder.local' : match,
  );
  return out;
}

export function normalizeValue(value: unknown, options: NormalizeOptions): unknown {
  if (typeof value === 'string') return normalizeString(value, options);
  if (Array.isArray(value)) return value.map((item) => normalizeValue(item, options));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizeValue(item, options)]));
  }
  return value;
}

export function normalizeRecording(recording: Recording, options: NormalizeOptions): Recording {
  const headers = normalizeValue(recording.response.headers, options) as Record<string, string | string[]>;
  // Rails adds "; charset=utf-8", Next does not; only the media type is part of the contract.
  const contentType = headers['content-type'];
  if (typeof contentType === 'string') headers['content-type'] = contentType.split(';')[0].trim().toLowerCase();
  return {
    ...recording,
    response: { ...recording.response, headers, body: normalizeValue(recording.response.body, options) },
    emails: recording.emails && (normalizeValue(recording.emails, options) as Recording['emails']),
    db: recording.db && (normalizeValue(recording.db, options) as Recording['db']),
  };
}
