// Runs the app on the seed data for manual checks and the end-to-end tests, until stopped.
//   node scripts/parity/serve.ts [--no-build] [--keep-data]
// It starts from the seed data (every public table emptied and loaded again), as the tests need. With
// --keep-data the local database stays as it is: what an admin set there, its products, orders and accounts.
// Next (production build, rebuilt first unless --no-build) on the local Supabase stack, with the
// Resend, Cloudinary and Google Routes / Places / WhatsApp mocks. A control server on CONTROL_PORT answers POST /reset
// (back to the seed data), GET /emails (what the Resend mock received), GET /cloudinary (the images
// the Cloudinary mock stored and deleted), GET /whatsapp (the WhatsApp messages the Graph mock received),
// POST /cloudinary/fail ({"destroy": true} makes deletes fail), POST /whatsapp/fail ({"code": 132001,
// "status": 400, "times": 1} makes the Graph mock refuse the next sends),
// POST /categories ({"names": [...]} makes them the only live categories),
// POST /payments/overdue ({"orderId": n} puts an order awaiting its online payment past its deadline),
// POST /order-requests/hold ({"actor", "key", "requestHash", "scope", "ageHours"?} claims an
// Idempotency-Key as if its request were still running, or a claim that many hours old) and
// GET /accounts/<id> (a customer account as the database and Supabase Auth hold it),
// POST /courier-cities ({"cities": [{"id", "name", "allowAsOrigin"?, "allowAsDestination"?}]} gives the
// mock courier exactly that city list, the test's own values; the seed has none) and
// POST /courier-cities/clear (no cities: checkout offers pickup only). Stopping the stack clears them.
// Push (docs/PUSH.md): GET /push (the pushes the Expo mock received), GET /push/devices (the phones
// registered, with the guest orders each follows) and POST /push/overdue (every push sent so far made
// 20 minutes old, so the receipt check reads it).
// The PayFast mock (lib/mock-payfast.ts) has its own test controls on PAYFAST_PORT.
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { CLOUDINARY_PORT, CONTROL_PORT, NEXT_HOST, NEXT_PORT, NEXT_URL, PAYFAST_PORT, RESEND_PORT, ROUTES_PORT, supabaseStack } from './config.ts';
import { startMockPayfast } from './lib/mock-payfast.ts';
import { writeAssets } from './lib/assets.ts';
import { clearTestCities, linkSeededAccounts, psql, queryJson, resetData, setTestCities, showBrands, showOnlyCategories, type TestCity } from './lib/db.ts';
import { startMockCloudinary } from './lib/mock-cloudinary.ts';
import { startMockResend } from './lib/mock-resend.ts';
import { startMockRoutes } from './lib/mock-routes.ts';
import { parseServeOptions } from './lib/serve-options.ts';
import { buildNext, nextBuildExists, startNext, stopProcess, type ManagedProcess } from './lib/stack.ts';
import { CREDENTIALS } from './scenarios/fixtures.ts';

const options = parseServeOptions(process.argv.slice(2));

writeAssets();
if (options.keepData) await linkSeededAccounts();
else await resetData();
const resend = await startMockResend(RESEND_PORT);
const cloudinary = await startMockCloudinary(CLOUDINARY_PORT);
const routes = await startMockRoutes(ROUTES_PORT);
const payfast = await startMockPayfast(PAYFAST_PORT, NEXT_URL);
const processes: ManagedProcess[] = [];

const control = createServer((req, res) => {
  void (async () => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST' && req.url === '/reset') {
      await resetData();
      resend.clear();
      cloudinary.failDestroy = false;
      routes.whatsapp.length = 0;
      payfast.baskets.clear();
      payfast.transactions.length = 0;
      payfast.notices.length = 0;
      payfast.options = { skipNotice: false, statusAmount: null };
      routes.whatsappFailures.length = 0;
      routes.push.length = 0;
      routes.pushReceiptRequests.length = 0;
      res.end(JSON.stringify({ reset: true }));
    } else if (req.method === 'GET' && req.url === '/emails') {
      res.end(JSON.stringify(resend.emails));
    } else if (req.method === 'POST' && req.url === '/courier-cities') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { cities?: unknown };
      if (!Array.isArray(body.cities) || body.cities.length === 0) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: 'cities: a list of {id, name}' }));
        return;
      }
      try {
        setTestCities(body.cities as TestCity[]);
      } catch (error) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
        return;
      }
      res.end(JSON.stringify({ cities: body.cities.length }));
    } else if (req.method === 'POST' && req.url === '/courier-cities/clear') {
      clearTestCities();
      res.end(JSON.stringify({ cleared: true }));
    } else if (req.method === 'POST' && req.url === '/payments/overdue') {
      // An order awaiting its online payment, put past its deadline (as if 30 minutes had gone by).
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { orderId?: unknown };
      const orderId = Number(body.orderId);
      if (!Number.isInteger(orderId) || orderId <= 0) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: 'orderId: an order id' }));
        return;
      }
      psql(
        supabaseStack().DB_URL,
        `update public.orders set payment_expires_at = (now() at time zone 'utc') - interval '1 minute' where id = ${orderId} and payment_status = 'pending_payment'`,
      );
      res.end(JSON.stringify({ overdue: orderId }));
    } else if (req.method === 'POST' && req.url === '/delivery/flat') {
      // Every delivery costs one amount, whatever its weight and city (one slab up to 1000 kg, no fuel, no
      // GST; the slower services a little dearer), for the tests written around a fixed charge.
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { charge?: unknown };
      const charge = Number(body.charge);
      if (!Number.isFinite(charge) || charge < 0 || charge > 99_000 || Number(charge.toFixed(2)) !== charge) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: 'charge: rupees, 0 or more, at most 2 decimals' }));
        return;
      }
      const flat = (local: number) => ({
        zoned: false,
        slabs: [{ upToGrams: 1_000_000, local, other: local }],
        extraStepGrams: 1000,
        extraLocal: 0,
        extraOther: 0,
        fuelPercent: 0,
        gstPercent: 0,
      });
      const card = JSON.stringify({ express: flat(charge), economy: flat(charge + 1), overland: flat(charge + 2) });
      psql(supabaseStack().DB_URL, `update public.store_settings set courier_rate_card = '${card}'::jsonb where id = 1`);
      res.end(JSON.stringify({ charge }));
    } else if (req.method === 'POST' && req.url === '/addresses/without-city') {
      // A customer's saved address from before cities (no city), for the checkout test that asks for it.
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { userId?: unknown };
      const userId = Number(body.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: 'userId: a customer id' }));
        return;
      }
      psql(
        supabaseStack().DB_URL,
        `insert into public.user_addresses (user_id, label, address) values (${userId}, 'Old home', 'House 2, Street 5, Farid Town')`,
      );
      res.end(JSON.stringify({ added: userId }));
    } else if (req.method === 'POST' && req.url === '/order-requests/hold') {
      // An Idempotency-Key claimed and still being worked on (lib/server/idempotency.ts), or one `ageHours`
      // old, for the tests of 409 idempotency_in_progress and the daily expiry. Every value is checked
      // against the table's own rules before it reaches SQL.
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, unknown>;
      const text = (value: unknown, pattern: RegExp) => (typeof value === 'string' && pattern.test(value) ? value : null);
      const actor = text(body.actor, /^(user:[1-9][0-9]{0,18}|guest:[0-9a-f]{64})$/);
      const key = text(body.key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      const requestHash = text(body.requestHash, /^[0-9a-f]{64}$/);
      const scope = text(body.scope, /^(orders|payments_start)$/);
      const ageHours = body.ageHours === undefined ? 0 : body.ageHours;
      if (!actor || !key || !requestHash || !scope || typeof ageHours !== 'number' || !Number.isInteger(ageHours) || ageHours < 0 || ageHours > 48) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: 'actor, key (a UUID v4), requestHash (sha256 hex), scope (orders | payments_start), ageHours (0 to 48)' }));
        return;
      }
      psql(
        supabaseStack().DB_URL,
        `insert into public.order_requests (actor, key, scope, request_hash, status, created_at, locked_until)
         values ('${actor}', '${key}', '${scope}', '${requestHash}', 'processing', (now() at time zone 'utc') - interval '${ageHours} hours',
                 (now() at time zone 'utc') + interval '15 minutes')`,
      );
      res.end(JSON.stringify({ held: key }));
    } else if (req.method === 'GET' && /^\/accounts\/[1-9][0-9]{0,14}$/.test(req.url ?? '')) {
      // A customer account (e2e/account-closing.spec.ts): the profile, how many saved addresses it has, and
      // its Supabase Auth login's address and ban. The id is digits only before it reaches SQL.
      const id = Number((req.url ?? '').split('/')[2]);
      const [account] = queryJson(
        `select u.id, u.name, u.email, u.phone_number as "phoneNumber", u.address, u.auth_email as "authEmail",
                u.disabled_at as "disabledAt", (select count(*)::int from public.user_addresses a where a.user_id = u.id) as "savedAddresses",
                au.email as "authUserEmail", coalesce(au.banned_until > now(), false) as banned
         from public.users u left join auth.users au on au.id = u.auth_user_id where u.id = ${id}`,
      );
      if (!account) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: `no account ${id}` }));
        return;
      }
      res.end(JSON.stringify(account));
    } else if (req.method === 'GET' && req.url === '/push') {
      res.end(JSON.stringify(routes.push));
    } else if (req.method === 'GET' && req.url === '/push/devices') {
      res.end(
        JSON.stringify(
          queryJson(
            `select d.expo_token as token, d.platform, d.user_id as "userId", d.app_version as "appVersion",
                    coalesce((select json_agg(s.order_id order by s.order_id) from public.push_order_subscriptions s where s.device_id = d.id), '[]'::json) as orders
             from public.push_devices d order by d.id`,
          ),
        ),
      );
    } else if (req.method === 'POST' && req.url === '/push/overdue') {
      psql(supabaseStack().DB_URL, `update public.push_messages set created_at = created_at - interval '20 minutes' where receipt_checked_at is null`);
      res.end(JSON.stringify({ overdue: true }));
    } else if (req.method === 'GET' && req.url === '/whatsapp') {
      res.end(JSON.stringify(routes.whatsapp));
    } else if (req.method === 'POST' && req.url === '/whatsapp/fail') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { code?: unknown; status?: unknown; times?: unknown };
      const code = typeof body.code === 'number' ? body.code : 132001;
      const status = typeof body.status === 'number' ? body.status : 400;
      const times = typeof body.times === 'number' ? Math.min(Math.max(body.times, 1), 10) : 1;
      for (let index = 0; index < times; index += 1) routes.whatsappFailures.push({ code, status });
      res.end(JSON.stringify({ failing: routes.whatsappFailures.length }));
    } else if (req.method === 'GET' && req.url === '/cloudinary') {
      res.end(JSON.stringify(cloudinary.calls));
    } else if (req.method === 'POST' && req.url === '/cloudinary/fail') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { destroy?: unknown };
      cloudinary.failDestroy = body.destroy === true;
      res.end(JSON.stringify({ failDestroy: cloudinary.failDestroy }));
    } else if (req.method === 'POST' && req.url === '/categories') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { names?: unknown };
      if (!Array.isArray(body.names) || body.names.length === 0 || !body.names.every((name) => typeof name === 'string')) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: 'names: a list of category names' }));
        return;
      }
      showOnlyCategories(body.names);
      res.end(JSON.stringify({ categories: body.names }));
    } else if (req.method === 'POST' && req.url === '/brands') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as { count?: unknown };
      if (typeof body.count !== 'number' || !Number.isInteger(body.count) || body.count < 0 || body.count > 200) {
        res.statusCode = 422;
        res.end(JSON.stringify({ error: 'count: a whole number of brands, 0 to 200' }));
        return;
      }
      showBrands(body.count);
      res.end(JSON.stringify({ brands: body.count }));
    } else {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: `no ${req.method} ${req.url}` }));
    }
  })().catch((error: unknown) => {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: String(error) }));
  });
});
await new Promise<void>((resolve) => control.listen(CONTROL_PORT, '127.0.0.1', resolve));

const shutdown = async () => {
  for (const proc of processes.reverse()) await stopProcess(proc);
  // The test cities go with the stack: nothing the tests made stays in the local list.
  try {
    clearTestCities();
  } catch {
    // The database is stopped already.
  }
  await resend.close();
  await cloudinary.close();
  await routes.close();
  await payfast.close();
  control.close();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());

try {
  if (options.build || !nextBuildExists()) buildNext();
  processes.push(await startNext());
} catch (error) {
  console.error(error);
  await shutdown();
}

console.log(`Stack ready at ${NEXT_URL}; control on port ${CONTROL_PORT}.`);
if (NEXT_HOST === '0.0.0.0') {
  // PARITY_NEXT_HOST=0.0.0.0: a phone on this network (the mobile app's development build) reaches it here.
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((address) => address && address.family === 'IPv4' && !address.internal)
    .map((address) => `http://${address!.address}:${NEXT_PORT}`);
  console.log(`Also on this network (test data, trusted networks only): ${lan.join(', ') || 'no network address found'}.`);
}
for (const [role, credentials] of Object.entries(CREDENTIALS)) console.log(`  ${role}: ${credentials.login} / ${credentials.password}`);
