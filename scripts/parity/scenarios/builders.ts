import type { FormValue, RequestSpec, Role, Scenario } from '../lib/types.ts';

export function scenario(
  id: string,
  covers: string | string[],
  title: string,
  request: RequestSpec,
  extra: Omit<Partial<Scenario>, 'id' | 'covers' | 'title' | 'request'> = {},
): Scenario {
  return { id, covers: Array.isArray(covers) ? covers : [covers], title, request, ...extra };
}

export const get = (path: string, as?: Role): RequestSpec => ({ method: 'GET', path, as });
export const post = (path: string, json?: unknown, as?: Role): RequestSpec => ({ method: 'POST', path, json, as });
export const put = (path: string, json?: unknown, as?: Role): RequestSpec => ({ method: 'PUT', path, json, as });
export const del = (path: string, as?: Role): RequestSpec => ({ method: 'DELETE', path, as });

export const multipart = (method: 'POST' | 'PUT', path: string, form: Array<[string, FormValue]>, as?: Role): RequestSpec => ({
  method,
  path,
  form,
  as,
});

/** A call made to Rails directly rather than through a Next /api route. */
export const rails = (request: RequestSpec): RequestSpec => ({ ...request, target: 'rails' });
