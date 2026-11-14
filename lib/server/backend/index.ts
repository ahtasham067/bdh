import 'server-only';
import { dispatch } from './router';

/**
 * Calls the backend in process: `path` is an API path such as `/products?page=2` (without `/api`),
 * `init` a fetch-style request. The response is shaped as the Rails API answered it.
 */
export async function backendFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return dispatch(new Request(new URL(`/api${path}`, 'http://backend.internal'), init));
}

/** For Next routes that expose a backend endpoint unchanged (status, body and content type). */
export async function passThrough(request: Request, path: string): Promise<Response> {
  const headers = new Headers();
  for (const name of ['accept', 'authorization', 'content-type']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const response = await backendFetch(path, { method: request.method, headers, body: hasBody ? await request.arrayBuffer() : undefined });
  const responseHeaders: Record<string, string> = { 'content-type': response.headers.get('content-type') ?? 'application/json; charset=utf-8' };
  // A download (a workbook) keeps its file name, and the product workbook tells how many pictures it lacks.
  for (const name of ['content-disposition', 'x-missing-pictures']) {
    const value = response.headers.get(name);
    if (value) responseHeaders[name] = value;
  }
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}
