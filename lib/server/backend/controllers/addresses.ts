import 'server-only';
import { listedCity } from '@/lib/delivery-cities';
import { cityMessage } from '@/lib/guest-checkout';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { deliveryCities } from '../courier-cities';
import { check, db } from '../data';
import { RecordNotFound, renderJson } from '../http';
import type { ActionContext } from '../router';

// A customer's saved delivery addresses (added after the port): at most MAX_ADDRESSES, each with a
// label, the address and its city (one of the shop's city list, Leopards' cities, lib/delivery-cities.ts:
// the courier prices and delivers by it). An address saved before cities has none, and a saved city
// Leopards no longer lists doesn't count: the checkout asks for the city, then saves it here (PATCH).
// Customers only, and each sees, changes and removes only their own.

export const MAX_ADDRESSES = 5;

interface AddressRow {
  id: number;
  label: string;
  address: string;
  city: string | null;
}

const COLUMNS = 'id, label, address, city';

const addressJson = (row: AddressRow) => ({ id: row.id, label: row.label, address: row.address, city: row.city });

const unauthorized = () => renderJson({ error: 'Unauthorized' }, 401);

// GET /addresses: the customer's own, newest first.
export async function index(ctx: ActionContext): Promise<Response> {
  const user = await ctx.auth.currentUser();
  if (!user) return unauthorized();
  const rows = check(
    await db().from('user_addresses').select(COLUMNS).eq('user_id', user.id).order('created_at', { ascending: false }).order('id', { ascending: false }),
  ) as AddressRow[];
  return renderJson(rows.map(addressJson));
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');

// POST /addresses { label, address, city }: every problem listed; refused past the limit.
export async function create(ctx: ActionContext): Promise<Response> {
  const user = await ctx.auth.currentUser();
  if (!user) return unauthorized();
  const params = ctx.params as Record<string, unknown>;
  const label = text(params.label);
  const address = text(params.address);
  const cities = await deliveryCities();
  const city = listedCity(params.city, cities)?.name ?? null;
  const errors: string[] = [];
  if (!label) errors.push('Give the address a name, like Home or Office.');
  else if (label.length > 40) errors.push('The name can be at most 40 characters.');
  if (!city) errors.push(cityMessage(cities));
  if (!address) errors.push('Enter the address.');
  else if (address.length > 300) errors.push('The address can be at most 300 characters.');
  const counted = await db().from('user_addresses').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
  if (counted.error) throw new Error(counted.error.message);
  if ((counted.count ?? 0) >= MAX_ADDRESSES) errors.push(`You can save at most ${MAX_ADDRESSES} addresses. Remove one first.`);
  if (errors.length > 0) return renderJson({ message: errors.join(' '), errors }, 422);
  const row = check(await db().from('user_addresses').insert({ user_id: user.id, label, address, city }).select(COLUMNS).single()) as AddressRow;
  return renderJson(addressJson(row), 201);
}

// PATCH /addresses/:id { city }: an address saved before cities, or whose city is no longer on the list,
// gets its city (the customer's own only).
export async function update(ctx: ActionContext): Promise<Response> {
  const user = await ctx.auth.currentUser();
  if (!user) return unauthorized();
  const id = rubyToI(ctx.params.id);
  const found = check(await db().from('user_addresses').select('id').eq('id', id).eq('user_id', user.id).limit(1)) as { id: number }[];
  if (found.length === 0) throw new RecordNotFound(`address ${String(ctx.params.id)}`);
  const cities = await deliveryCities();
  const city = listedCity((ctx.params as Record<string, unknown>).city, cities)?.name ?? null;
  if (!city) return renderJson({ message: cityMessage(cities), errors: [cityMessage(cities)] }, 422);
  const row = check(
    await db().from('user_addresses').update({ city, updated_at: new Date().toISOString() }).eq('id', id).eq('user_id', user.id).select(COLUMNS).single(),
  ) as AddressRow;
  return renderJson(addressJson(row));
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
