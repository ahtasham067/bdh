import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';

// A stand-in for PayFast (Pakistan) on the test stack (docs/PAYMENTS.md), so the end-to-end tests pay
// with no network and no money. It follows the integration lib/server/payments/payfast.ts implements:
//   POST /Ecommerce/api/Transaction/GetAccessToken   form: MERCHANT_ID, SECURED_KEY, BASKET_ID, TXNAMT, CURRENCY_CODE
//   POST /Ecommerce/api/Transaction/PostTransaction  the browser's form: a "hosted page" with Pay / Decline / Cancel
//   POST /mock/decide                                 the hosted page's buttons: notice to CHECKOUT_URL, then the
//                                                     browser back to SUCCESS_URL / FAILURE_URL
//   POST /status/api/token (customer_ip required, as PayFast's reference says), GET /status/api/transaction/:id
//   and GET /status/api/transaction/basket_id/:basket                the transaction status API
// and, for the tests: GET /mock/state (what it saw), POST /mock/options (skip the notice, report another
// amount), POST /mock/reset, POST /mock/notify (send a notice of the test's own making to the app),
// POST /mock/settle { basket, code? } (a pending transaction finishes at the bank: 000 unless told).
// The URLs the app gives (NEXT_PUBLIC_SITE_URL, localhost:3000 on the test stack) are sent to the
// server under test instead (appOrigin), so the browser stays on the tests' origin.

export const MOCK_PAYFAST = { merchantId: '9999', securedKey: 'payfast-parity-secured-key' } as const;

/** The mock's codes: PayFast's success code, its "pending" code, and two failures of the mock's own choosing. */
export const MOCK_PAYFAST_CODES = { paid: '000', pending: '001', declined: '97', cancelled: '98' } as const;

const BUTTONS: Record<keyof typeof MOCK_PAYFAST_CODES, string> = { paid: 'Pay', pending: 'Pending', declined: 'Decline', cancelled: 'Cancel' };
const MESSAGES: Record<keyof typeof MOCK_PAYFAST_CODES, string> = {
  paid: 'Processed OK',
  pending: 'Transaction pending',
  declined: 'Transaction declined',
  cancelled: 'Cancelled by user',
};

interface Basket {
  amount: string;
  token: string;
  successUrl?: string;
  failureUrl?: string;
  notifyUrl?: string;
}

interface Transaction {
  id: string;
  basketId: string;
  amount: string;
  code: string;
}

export interface MockPayfast {
  baskets: Map<string, Basket>;
  transactions: Transaction[];
  notices: { url: string; status: number; params: Record<string, string> }[];
  /** The customer_ip of each status token asked for (PayFast requires one). */
  statusIps: string[];
  options: { skipNotice: boolean; statusAmount: string | null };
  close(): Promise<void>;
}

export function payfastHash(basketId: string, code: string): string {
  return createHash('sha256').update(`${basketId}|${MOCK_PAYFAST.securedKey}|${MOCK_PAYFAST.merchantId}|${code}`).digest('hex');
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The app's URL, on the server under test (the mock replaces the configured site's origin). */
function onApp(url: string, appOrigin: string): string {
  try {
    const parsed = new URL(url);
    return `${appOrigin}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

function hostedPage(fields: Record<string, string>): string {
  const hidden = (outcome: string) =>
    `<form method="post" action="/mock/decide"><input type="hidden" name="basket" value="${escape(fields.BASKET_ID ?? '')}">` +
    `<input type="hidden" name="outcome" value="${outcome}"><button type="submit">${BUTTONS[outcome as keyof typeof BUTTONS]}</button></form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>PayFast sandbox (mock)</title></head><body>
<h1>PayFast sandbox (mock)</h1>
<p>Merchant: ${escape(fields.MERCHANT_NAME ?? '')}</p>
<p id="amount">Amount: PKR ${escape(fields.TXNAMT ?? '')}</p>
<p id="basket">Basket: ${escape(fields.BASKET_ID ?? '')}</p>
${hidden('paid')}${hidden('pending')}${hidden('declined')}${hidden('cancelled')}
</body></html>`;
}

export async function startMockPayfast(port: number, appOrigin: string): Promise<MockPayfast> {
  const state: MockPayfast = {
    baskets: new Map(),
    transactions: [],
    notices: [],
    statusIps: [],
    options: { skipNotice: false, statusAmount: null },
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  const statusTokens = new Set<string>();

  const sendNotice = async (notifyUrl: string, params: Record<string, string>) => {
    const url = `${onApp(notifyUrl, appOrigin)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
    }).catch(() => null);
    state.notices.push({ url, status: response?.status ?? 0, params });
    return response?.status ?? 0;
  };

  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://mock');
      const json = (status: number, body: unknown) => {
        res.statusCode = status;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(body));
      };

      if (req.method === 'POST' && url.pathname === '/Ecommerce/api/Transaction/GetAccessToken') {
        const form = new URLSearchParams(await readBody(req));
        if (form.get('MERCHANT_ID') !== MOCK_PAYFAST.merchantId || form.get('SECURED_KEY') !== MOCK_PAYFAST.securedKey)
          return json(401, { message: 'Invalid merchant' });
        if (form.get('CURRENCY_CODE') !== 'PKR' || !/^\d+$/.test(form.get('TXNAMT') ?? '')) return json(400, { message: 'Invalid amount or currency' });
        const token = randomBytes(12).toString('hex');
        state.baskets.set(form.get('BASKET_ID') ?? '', { amount: form.get('TXNAMT') ?? '', token });
        return json(200, { MERCHANT_ID: MOCK_PAYFAST.merchantId, ACCESS_TOKEN: token, NAME: 'Mock merchant' });
      }

      if (req.method === 'POST' && url.pathname === '/Ecommerce/api/Transaction/PostTransaction') {
        const fields = Object.fromEntries(new URLSearchParams(await readBody(req)));
        const basket = state.baskets.get(fields.BASKET_ID ?? '');
        // The token and amount must be the ones of GetAccessToken, as PayFast checks.
        if (!basket || basket.token !== fields.TOKEN || basket.amount !== fields.TXNAMT || fields.MERCHANT_ID !== MOCK_PAYFAST.merchantId) {
          res.statusCode = 400;
          res.setHeader('content-type', 'text/html');
          return res.end('<!doctype html><title>Rejected</title><h1>Transaction rejected</h1>');
        }
        Object.assign(basket, { successUrl: fields.SUCCESS_URL, failureUrl: fields.FAILURE_URL, notifyUrl: fields.CHECKOUT_URL });
        res.setHeader('content-type', 'text/html; charset=utf-8');
        return res.end(hostedPage(fields));
      }

      if (req.method === 'POST' && url.pathname === '/mock/decide') {
        const form = new URLSearchParams(await readBody(req));
        const basketId = form.get('basket') ?? '';
        const basket = state.baskets.get(basketId);
        const outcome = form.get('outcome') as keyof typeof MOCK_PAYFAST_CODES;
        if (!basket || !(outcome in MOCK_PAYFAST_CODES)) return json(400, { message: 'Unknown basket' });
        const code = MOCK_PAYFAST_CODES[outcome];
        const transaction = { id: `MOCK${Date.now()}${randomBytes(3).toString('hex').toUpperCase()}`, basketId, amount: basket.amount, code };
        state.transactions.push(transaction);
        const params = {
          basket_id: basketId,
          err_code: code,
          err_msg: MESSAGES[outcome],
          transaction_id: transaction.id,
          validation_hash: payfastHash(basketId, code),
          PaymentName: 'Mock wallet',
        };
        if (!state.options.skipNotice && basket.notifyUrl) await sendNotice(basket.notifyUrl, params);
        const back = outcome === 'paid' ? basket.successUrl : basket.failureUrl;
        res.statusCode = 302;
        res.setHeader('location', `${onApp(back ?? '/', appOrigin)}?${new URLSearchParams(params)}`);
        return res.end();
      }

      if (req.method === 'POST' && url.pathname === '/status/api/token') {
        const form = new URLSearchParams(await readBody(req));
        if (form.get('merchant_id') !== MOCK_PAYFAST.merchantId || form.get('secured_key') !== MOCK_PAYFAST.securedKey)
          return json(401, { message: 'Invalid merchant' });
        if (form.get('grant_type') !== 'client_credentials' || !form.get('customer_ip')) return json(400, { code: '400', message: 'customer_ip is required' });
        state.statusIps.push(form.get('customer_ip') ?? '');
        const token = randomBytes(12).toString('hex');
        statusTokens.add(token);
        return json(200, { token, expiry: 3600 });
      }

      const transactionJson = (transaction: Transaction) => ({
        transaction_id: transaction.id,
        basket_id: transaction.basketId,
        status_code: transaction.code,
        transaction_amount: state.options.statusAmount ?? transaction.amount,
        PaymentName: 'Mock wallet',
      });
      const byBasket = /^\/status\/api\/transaction\/basket_id\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'GET' && byBasket) {
        const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
        if (!statusTokens.has(bearer)) return json(401, { message: 'Invalid token' });
        const basketId = decodeURIComponent(byBasket[1]);
        const transaction = state.transactions.filter((entry) => entry.basketId === basketId).at(-1);
        if (!transaction) return json(200, { status_code: '404', status_msg: 'Transaction not found' });
        return json(200, transactionJson(transaction));
      }

      const status = /^\/status\/api\/transaction\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'GET' && status) {
        const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
        if (!statusTokens.has(bearer)) return json(401, { message: 'Invalid token' });
        const transaction = state.transactions.find((entry) => entry.id === decodeURIComponent(status[1]));
        // PayFast answers 200 for an unknown transaction too.
        if (!transaction) return json(200, { status_code: '404', status_msg: 'Transaction not found' });
        return json(200, transactionJson(transaction));
      }

      // --- Test controls ---
      if (req.method === 'GET' && url.pathname === '/mock/state') {
        return json(200, { transactions: state.transactions, notices: state.notices, statusIps: state.statusIps, options: state.options });
      }
      if (req.method === 'POST' && url.pathname === '/mock/options') {
        const body = JSON.parse((await readBody(req)) || '{}') as { skipNotice?: unknown; statusAmount?: unknown };
        state.options = { skipNotice: body.skipNotice === true, statusAmount: typeof body.statusAmount === 'string' ? body.statusAmount : null };
        return json(200, state.options);
      }
      if (req.method === 'POST' && url.pathname === '/mock/reset') {
        state.baskets.clear();
        state.transactions.length = 0;
        state.notices.length = 0;
        state.statusIps.length = 0;
        state.options = { skipNotice: false, statusAmount: null };
        return json(200, { reset: true });
      }
      // A pending transaction finishes at the bank (no notice: PayFast's record changes, nothing is sent).
      if (req.method === 'POST' && url.pathname === '/mock/settle') {
        const body = JSON.parse((await readBody(req)) || '{}') as { basket?: unknown; code?: unknown };
        const transaction = state.transactions.filter((entry) => entry.basketId === body.basket).at(-1);
        if (!transaction) return json(404, { message: 'Unknown basket' });
        transaction.code = typeof body.code === 'string' ? body.code : MOCK_PAYFAST_CODES.paid;
        return json(200, transaction);
      }
      // A notice of the test's own making (forged, replayed...), sent to the app as PayFast would.
      if (req.method === 'POST' && url.pathname === '/mock/notify') {
        const params = JSON.parse((await readBody(req)) || '{}') as Record<string, string>;
        const statusCode = await sendNotice(`${appOrigin}/api/payments/payfast/notify`, params);
        return json(200, { status: statusCode });
      }
      return json(404, { message: `no ${req.method} ${url.pathname}` });
    })().catch((error: unknown) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: String(error) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return state;
}
