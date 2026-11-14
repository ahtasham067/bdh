import 'server-only';
import { MAX_PLACE_LENGTH } from '@/lib/delivery-options';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { check, db } from '../data';
import { RecordNotFound, renderJson } from '../http';
import type { ActionContext } from '../router';
import { toLatLng } from '../delivery';

// A customer's saved delivery addresses (added after the port): at most MAX_ADDRESSES, each with a
// label, the address, and the place and pin the checkout's search or map gave it. Customers only, and
// each sees and removes only their own.

export const MAX_ADDRESSES = 5;

interface AddressRow {
  id: number;
  label: string;
  address: string;
  place: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
}

const COLUMNS = 'id, label, address, place, latitude, longitude';

const addressJson = (row: AddressRow) => ({
  id: row.id,
  label: row.label,
  address: row.address,
  place: row.place,
  location: row.latitude !== null && row.longitude !== null ? { lat: Number(row.latitude), lng: Number(row.longitude) } : null,
});

const unauthorized = () => renderJson({ error: 'Unauthorized' }, 401);

// GET /addresses: the customer's own, newest first.
export async function index(ctx: ActionContext): Promise<Response> {
  const user = await ctx.auth.currentUser();
  if (!user) return unauthorized();
  const rows = check(await db().from('user_addresses').select(COLUMNS).eq('user_id', user.id).order('created_at', { ascending: false }).order('id', { ascending: false })) as AddressRow[];
  return renderJson(rows.map(addressJson));
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');

// POST /addresses { label, address, place?, location? }: every problem listed; refused past the limit.
export async function create(ctx: ActionContext): Promise<Response> {
  const user = await ctx.auth.currentUser();
  if (!user) return unauthorized();
  const params = ctx.params as Record<string, unknown>;
  const label = text(params.label);
  const address = text(params.address);
  const place = text(params.place);
  const location = params.location === undefined || params.location === null ? null : toLatLng(params.location);
  const errors: string[] = [];
  if (!label) errors.push('Give the address a name, like Home or Office.');
  else if (label.length > 40) errors.push('The name can be at most 40 characters.');
  if (!address) errors.push('Enter the address.');
  else if (address.length > 300) errors.push('The address can be at most 300 characters.');
  if (place.length > MAX_PLACE_LENGTH) errors.push(`The place can be at most ${MAX_PLACE_LENGTH} characters.`);
  if (params.location !== undefined && params.location !== null && !location) errors.push('The location is not valid. Please set it again on the map.');
  const counted = await db().from('user_addresses').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
  if (counted.error) throw new Error(counted.error.message);
  if ((counted.count ?? 0) >= MAX_ADDRESSES) errors.push(`You can save at most ${MAX_ADDRESSES} addresses. Remove one first.`);
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);
  const row = check(
    await db()
      .from('user_addresses')
      .insert({ user_id: user.id, label, address, place: place || null, latitude: location?.lat ?? null, longitude: location?.lng ?? null })
      .select(COLUMNS)
      .single(),
  ) as AddressRow;
  return renderJson(addressJson(row), 201);
}

// DELETE /addresses/:id: the customer's own only (anyone else's is not found).
export async function destroy(ctx: ActionContext): Promise<Response> {
  const user = await ctx.auth.currentUser();
  if (!user) return unauthorized();
  const id = rubyToI(ctx.params.id);
  const found = check(await db().from('user_addresses').select('id').eq('id', id).eq('user_id', user.id).limit(1)) as { id: number }[];
  if (found.length === 0) throw new RecordNotFound(`address ${String(ctx.params.id)}`);
  check(await db().from('user_addresses').delete().eq('id', id).eq('user_id', user.id));
  return new Response(null, { status: 204 });
}
