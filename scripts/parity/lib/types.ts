export type Role = 'anon' | 'ali' | 'sara' | 'mixed' | 'admin' | 'stockManager' | 'legacyAdmin' | 'superAdmin';

/**
 * `next` = the Next.js /api routes the browser calls; `rails` = Rails was called directly (the SSR page,
 * related products, Rails-only endpoints). Those are replayed against the Next route that replaced them.
 */
export type Target = 'next' | 'rails';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A multipart file: an asset from tmp/parity/assets, literal text, or text captured earlier in the suite. */
export type FileSpec =
  | { file: string; name?: string; type?: string }
  | { text: string; name: string; type?: string }
  | { fromVar: string; name: string; type?: string };

export type FormValue = string | FileSpec;

export interface RequestSpec {
  method: HttpMethod;
  /** Path and query; `{{var}}` placeholders are filled from earlier captures. */
  path: string;
  target?: Target;
  as?: Role;
  json?: unknown;
  /** Ordered multipart entries (repeated keys allowed). */
  form?: Array<[string, FormValue]>;
  /** Raw request body sent as-is. */
  body?: string;
  headers?: Record<string, string>;
}

export type ViewName =
  | 'products'
  | 'product_sizes'
  | 'categories'
  | 'users'
  | 'admin_users'
  | 'orders'
  | 'order_items'
  | 'shipping_addresses'
  | 'revenues';

export interface CandidatePolicy {
  /** Not replayed on the new backend (e.g. a Rails-only endpoint that is intentionally not ported). */
  skip?: string;
  /** Replayed against another path (e.g. a new Next route replacing a direct Rails call). */
  path?: string;
  /** A known, approved behaviour change (fix set F-1..F-5, accepted deviations); a diff is reported as EXPECTED. */
  expectedDiff?: string;
  /** Response keys the new backend may add, e.g. refreshToken. */
  allowExtraKeys?: string[];
}

export interface Scenario {
  id: string;
  /** Inventory ids from the migration plan (C1, O2, AD9, ...). */
  covers: string[];
  title: string;
  request: RequestSpec;
  /** varName -> `json:<path>` | `text` | `email:reset-token`. */
  capture?: Record<string, string>;
  /** Logical DB views to record after the request. */
  db?: ViewName[];
  /** Record the emails sent while handling the request. */
  emails?: boolean;
  /** JSON paths ($.orders, $.body.data) whose arrays compare as sets because Rails does not order them. */
  unordered?: string[];
  candidate?: CandidatePolicy;
}

export interface Suite {
  id: string;
  title: string;
  scenarios: Scenario[];
}

export type BodyType = 'json' | 'text' | 'html' | 'empty';

export interface RecordedResponse {
  status: number;
  headers: Record<string, string | string[]>;
  bodyType: BodyType;
  body: unknown;
}

export interface RecordedEmail {
  from?: unknown;
  to?: unknown;
  subject?: unknown;
  replyTo?: unknown;
  html?: string;
}

export interface Recording {
  suite: string;
  scenario: string;
  title: string;
  covers: string[];
  request: { method: HttpMethod; path: string; target: Target; as: Role };
  response: RecordedResponse;
  emails?: RecordedEmail[];
  db?: Partial<Record<ViewName, unknown[]>>;
  /** Cloudinary uploads and deletions the request caused (informational, not compared). */
  cloudinary?: Array<{ action: string; publicId: string; format?: string; bytes?: number }>;
  /** The harness could not run the scenario (e.g. a capture it depends on is missing). */
  error?: string;
}

/** fixtures/meta.json: when Rails seeded the fixture data, the highest Active Storage blob id it created, and row counts. */
export interface FixtureMeta {
  preparedAt: string;
  maxBlobId: number;
  counts: Record<string, number>;
}
