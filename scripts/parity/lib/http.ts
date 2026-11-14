import { readFileSync } from 'node:fs';
import { NEXT_URL } from '../config.ts';
import { assetPath } from './assets.ts';
import { redactSetCookie } from './redact.ts';
import type { BodyType, FileSpec, RecordedResponse, RequestSpec, Role } from './types.ts';

const RECORDED_HEADERS = [
  'content-type',
  'content-disposition',
  'location',
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
];

export interface RequestContext {
  tokens: Partial<Record<Role, string>>;
  vars: Record<string, string>;
}

export interface SentResponse {
  response: RecordedResponse;
  /** Unparsed body, for captures such as an exported CSV. */
  text: string;
}

function toFile(spec: FileSpec, vars: Record<string, string>): File {
  if ('file' in spec) {
    return new File([new Uint8Array(readFileSync(assetPath(spec.file)))], spec.name ?? spec.file, { type: spec.type ?? '' });
  }
  if ('text' in spec) return new File([spec.text], spec.name, { type: spec.type ?? 'text/plain' });
  const text = vars[spec.fromVar];
  if (text === undefined) throw new Error(`Unknown variable ${spec.fromVar} for file ${spec.name}`);
  return new File([text], spec.name, { type: spec.type ?? 'text/plain' });
}

function parseBody(contentType: string, text: string): { bodyType: BodyType; body: unknown } {
  if (text.length === 0) return { bodyType: 'empty', body: null };
  if (contentType.includes('application/json')) {
    try {
      return { bodyType: 'json', body: JSON.parse(text) };
    } catch {
      return { bodyType: 'text', body: text };
    }
  }
  // Next.js error pages: only the fact that HTML came back matters, not its build-specific markup.
  if (contentType.includes('text/html')) return { bodyType: 'html', body: null };
  return { bodyType: 'text', body: text };
}

export async function send(spec: RequestSpec, ctx: RequestContext): Promise<SentResponse> {
  const url = `${NEXT_URL}${spec.path}`;
  const headers = new Headers();

  let body: string | FormData | undefined;
  if (spec.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(spec.json);
  } else if (spec.form) {
    const form = new FormData();
    for (const [key, value] of spec.form) {
      if (typeof value === 'string') form.append(key, value);
      else form.append(key, toFile(value, ctx.vars));
    }
    body = form;
  } else if (spec.body !== undefined) {
    body = spec.body;
  }

  const role = spec.as ?? 'anon';
  if (role !== 'anon') {
    const token = ctx.tokens[role];
    if (!token) throw new Error(`No token for role ${role}`);
    headers.set('authorization', `Bearer ${token}`);
  }
  for (const [key, value] of Object.entries(spec.headers ?? {})) {
    if (value === '') headers.delete(key);
    else headers.set(key, value);
  }

  const res = await fetch(url, { method: spec.method, headers, body, redirect: 'manual' });
  const text = await res.text();
  const recordedHeaders: Record<string, string | string[]> = {};
  for (const name of RECORDED_HEADERS) {
    const value = res.headers.get(name);
    if (value !== null) recordedHeaders[name] = value;
  }
  const cookies = res.headers.getSetCookie();
  if (cookies.length > 0) recordedHeaders['set-cookie'] = cookies.map(redactSetCookie);

  const { bodyType, body: parsed } = parseBody(res.headers.get('content-type') ?? '', text);
  return { response: { status: res.status, headers: recordedHeaders, bodyType, body: parsed }, text };
}
