import 'server-only';

/** Values Rails can put in `params`: strings from query/form fields, JSON values, and uploaded files. */
export type ParamValue = string | number | boolean | null | File | ParamValue[] | { [key: string]: ParamValue };
export type Params = { [key: string]: ParamValue };

// --- Errors, rendered the way the Rails app renders them in production -----------------------

/** Rendered through ActionDispatch::PublicExceptions: a JSON body only when the caller accepts JSON. */
export class HttpException extends Error {
  status: number;
  constructor(status: number, message = '') {
    super(message);
    this.status = status;
  }
}

export class RecordNotFound extends HttpException {
  constructor(message = 'Record not found') {
    super(404, message);
  }
}

/** `create!` failing validation outside a rescue (e.g. the guest customer of a manual order). */
export class RecordInvalid extends HttpException {
  constructor(message = 'Validation failed') {
    super(422, message);
  }
}

/** ApplicationController rescues this as JSON 422. */
export class ParameterMissing extends Error {
  param: string;
  constructor(param: string) {
    super(`param is missing or the value is empty: ${param}`);
    this.param = param;
  }
}

/** Pundit::NotAuthorizedError, rescued as JSON 403. */
export class NotAuthorized extends Error {}

/**
 * A request that can't be done for a reason the person can act on (added after the port; e.g. a
 * picture that couldn't be uploaded): JSON 422 with the message, in the shape validation errors use.
 */
export class Unprocessable extends Error {}

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  404: 'Not Found',
  422: 'Unprocessable Content',
  500: 'Internal Server Error',
};

export function renderJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function acceptsJson(request: Request): boolean {
  const accept = request.headers.get('accept') ?? '';
  // Rails ignores browser-style Accept lists; `*/*` (fetch's default) renders HTML, i.e. an empty body here.
  return accept.includes('application/json') && !/,\s*\*\/\*|\*\/\*\s*,/.test(accept);
}

export function renderException(status: number, request: Request): Response {
  if (acceptsJson(request)) return renderJson({ status, error: STATUS_TEXT[status] ?? STATUS_TEXT[500] }, status);
  return new Response(null, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

export function renderError(error: unknown, request: Request): Response {
  if (error instanceof ParameterMissing) {
    const message = `Missing required parameter: ${error.param}`;
    return renderJson({ message, errors: [message] }, 422);
  }
  if (error instanceof NotAuthorized) return renderJson({ error: 'Forbidden' }, 403);
  if (error instanceof Unprocessable) return renderJson({ message: error.message, errors: [error.message] }, 422);
  if (error instanceof HttpException) return renderException(error.status, request);
  console.error('[backend] unhandled error', error);
  return renderException(500, request);
}

// --- Params ----------------------------------------------------------------------------------

/** Rack's nested key parsing: `product[name]` -> { product: { name } }, `ids[]` -> arrays. */
export function parseNested(entries: Iterable<[string, ParamValue]>): Params {
  const params: Params = {};
  for (const [rawKey, value] of entries) {
    const match = /^([^[\]]+)((?:\[[^\]]*\])*)$/.exec(rawKey);
    const keys = match ? [match[1], ...[...match[2].matchAll(/\[([^\]]*)\]/g)].map((part) => part[1])] : [rawKey];
    let target: Params | ParamValue[] = params;
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const last = i === keys.length - 1;
      if (Array.isArray(target)) {
        target.push(value);
        break;
      }
      if (last) {
        target[key] = value;
      } else {
        const nextIsArray = keys[i + 1] === '';
        const existing = target[key];
        if (nextIsArray) {
          if (!Array.isArray(existing)) target[key] = [];
          (target[key] as ParamValue[]).push(value);
          break;
        }
        if (existing === null || typeof existing !== 'object' || Array.isArray(existing) || existing instanceof File) {
          target[key] = {};
        }
        target = target[key] as Params;
      }
    }
  }
  return params;
}

export interface ParamsWrapper {
  key: string;
  attributes: readonly string[];
}

export class BadRequest extends HttpException {
  constructor() {
    super(400, 'Unparseable request body');
  }
}

/**
 * Builds Rails' `params`: query string, then the request body, then path params. For JSON bodies
 * ParamsWrapper copies the controller model's attributes under its key unless the key is present.
 */
export async function readParams(request: Request, pathParams: Record<string, string>, wrapper?: ParamsWrapper): Promise<Params> {
  const url = new URL(request.url);
  const query = parseNested(url.searchParams.entries());
  const contentType = request.headers.get('content-type') ?? '';
  let body: Params = {};
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (contentType.includes('application/json')) {
      const text = await request.text();
      if (text.trim()) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new BadRequest();
        }
        body = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Params) : { _json: parsed as ParamValue };
      }
      if (wrapper && !(wrapper.key in body) && !(wrapper.key in query)) {
        const wrapped: Params = {};
        for (const attribute of wrapper.attributes) if (attribute in body) wrapped[attribute] = body[attribute];
        body = { ...body, [wrapper.key]: wrapped };
      }
    } else if (contentType.includes('multipart/form-data') || contentType.includes('application/x-www-form-urlencoded')) {
      const form = await request.formData();
      body = parseNested(form.entries() as Iterable<[string, ParamValue]>);
    }
  }
  return { ...query, ...body, ...pathParams };
}

function isBlank(value: ParamValue | undefined): boolean {
  if (value === undefined || value === null || value === false) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (value instanceof File) return false;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

/** `params.require(key)`. */
export function requireParam(params: Params, key: string): Params {
  const value = params[key];
  if (isBlank(value)) throw new ParameterMissing(key);
  if (typeof value !== 'object' || Array.isArray(value) || value instanceof File || value === null) {
    // Rails would call #permit on a String and raise NoMethodError.
    throw new HttpException(500, `params[${key}] is not a hash`);
  }
  return value;
}

/** `permit(*keys)` with scalar filters: nested hashes and arrays are dropped. */
export function permit(source: Params, keys: readonly string[]): Params {
  const permitted: Params = {};
  for (const key of keys) {
    if (!(key in source)) continue;
    const value = source[key];
    if (value === null || typeof value !== 'object' || value instanceof File) permitted[key] = value;
  }
  return permitted;
}

export function stringParam(value: ParamValue | undefined): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

/**
 * A list of record ids (added after the port: `ids=3,1,9` or `ids[]=3&ids[]=1`): positive whole
 * numbers only, each once, in the order given, at most `limit`. Anything else in it is left out.
 */
export function idListParam(value: ParamValue | undefined, limit: number): number[] {
  const parts = Array.isArray(value) ? value.map((part) => stringParam(part) ?? '') : (stringParam(value) ?? '').split(',');
  const ids: number[] = [];
  for (const part of parts) {
    const text = part.trim();
    if (!/^\d+$/.test(text)) continue;
    const id = Number(text);
    if (id > 0 && Number.isSafeInteger(id) && !ids.includes(id)) ids.push(id);
    if (ids.length === limit) break;
  }
  return ids;
}

/** Rails `.present?` on a param value. */
export function present(value: ParamValue | undefined): boolean {
  return !isBlank(value);
}
