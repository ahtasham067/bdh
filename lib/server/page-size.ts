import 'server-only';
import { Authentication } from '@/lib/server/backend/auth';
import { rubyToI } from '@/lib/server/rails-compat/integer';

// The largest page a request without an admin token may ask for, in the `/api/products` and
// `/api/orders` route handlers (the mobile app's contract, milestone M0a). The backend reads `perPage`
// with Ruby's to_i (`positiveInt` in controllers/products.ts), so the cap reads it the same way.
// Admin pages send their token and keep their sizes (orders 10000, the manual order's products 1000);
// the sitemap, the exports and the server pages call the backend in process and never pass here.

export const PUBLIC_MAX_PER_PAGE = 100;

/** Whether any `perPage` value asks for more than the public maximum. */
export function asksPastCap(values: readonly string[]): boolean {
  return values.some((value) => rubyToI(value) > PUBLIC_MAX_PER_PAGE);
}

/**
 * Caps `params`' perPage at 100 unless the request carries an active admin's token. Returns whether it
 * changed them. The token is checked only when the request asks for more than 100, so every other
 * request costs nothing extra.
 */
export async function capPerPage(request: Request, params: URLSearchParams): Promise<boolean> {
  if (!asksPastCap(params.getAll('perPage'))) return false;
  if (await new Authentication(request).currentAdmin()) return false;
  params.set('perPage', String(PUBLIC_MAX_PER_PAGE));
  return true;
}
