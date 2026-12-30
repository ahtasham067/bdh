import 'server-only';
import { createHash, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { envValue } from '@/lib/server/env-value';
import {
  PaymentProviderError,
  type HostedPaymentForm,
  type PaymentNotice,
  type PaymentProvider,
  type PaymentRequest,
  type ProviderTransaction,
  type StatusContext,
} from './types';

// PayFast (Pakistan; APPS) hosted checkout, docs/PAYMENTS.md. The flow, as PayFast's integration
// describes it (the endpoints and the hash are to be confirmed against the guide PayFast sends with the
// merchant account; see "Open questions" there):
//   1. The server asks GetAccessToken for a one-time token (merchant id, secured key, basket id, amount,
//      currency). The secured key never leaves the server.
//   2. The browser posts a form to PostTransaction (the token, basket id, amount, return URLs...) and
//      the customer pays on PayFast's page: card, bank account, Easypaisa, JazzCash.
//   3. PayFast calls CHECKOUT_URL (its notice) and sends the customer to SUCCESS_URL / FAILURE_URL, both
//      with basket_id, err_code, transaction_id and validation_hash = sha256(basket_id|secured key|
//      merchant id|err_code). The hash covers neither the amount nor the transaction id, so a notice is
//      only believed once PayFast's status API (a separate bearer token, port 8443) confirms the
//      transaction, its basket, its amount and its success.
//   4. The status API is the one PayFast's public reference documents (premierpayfast.com/developers):
//      POST /token (merchant_id, secured_key, grant_type=client_credentials, customer_ip: required), then
//      GET /transaction/<transaction id>, or /transaction/basket_id/<basket id> when no transaction id is
//      known (a lost notice). Its codes: 00 processed, 001 pending, 002 time out, 79 "alternate success".
//
// PAYFAST_ENV (sandbox | live) picks the hosts; the credentials must be that environment's. Sandbox and
// live never mix: live only on Vercel's production, sandbox never there, and a host override may not
// point at the other environment's host.

const HOSTS = { sandbox: 'https://ipguat.apps.net.pk', live: 'https://ipg1.apps.net.pk' } as const;
/** PayFast's codes for a processed payment. */
const SUCCESS_CODES = new Set(['000', '00']);
/**
 * Not finished: 001 pending and 002 time out (the bank may still complete it), and 79 "alternate success
 * response", which PayFast hasn't confirmed for the hosted checkout. The attempt stays open (never failed,
 * never paid) until PayFast's status API says 00, or the deadline.
 */
export const OPEN_CODES: ReadonlySet<string> = new Set(['001', '002', '79']);
/** customer_ip for a status check with no customer behind it (a notice, the deadline). */
const SERVER_CUSTOMER_IP = '127.0.0.1';
const TIMEOUT_MS = 15_000;

export interface PayfastConfig {
  mode: 'sandbox' | 'live';
  merchantId: string;
  securedKey: string;
  merchantName: string;
  /** The payment API (GetAccessToken, PostTransaction). */
  apiBase: string;
  /** The transaction status API. */
  statusBase: string;
}

/** A base URL the server may call: https, or the test stack's mock on this machine. */
function safeBase(value: string): string | null {
  try {
    const url = new URL(value);
    const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

let warnedOldName = false;

/**
 * The configuration from the environment, or null (online payments off, checkout offers cash on delivery
 * only) when it is missing or unsafe: PAYFAST_ENABLED not true, PAYFAST_ENV not sandbox or live, an empty
 * merchant id or secured key, live keys outside Vercel's production or sandbox keys inside it (a sandbox
 * "payment" must never approve a real order), or a host override of the other environment. Values are
 * cleaned of pasted spaces and surrounding quotes (envValue).
 */
export function payfastConfig(env: Record<string, string | undefined> = process.env): PayfastConfig | null {
  // Off unless switched on (PAYFAST_ENABLED=true), whatever keys are set: the shop turns online payment
  // on when PayFast has approved it.
  if (envValue(env.PAYFAST_ENABLED) !== 'true') return null;
  const mode = envValue(env.PAYFAST_ENV)?.toLowerCase();
  if (!mode && envValue(env.PAYFAST_MODE) && !warnedOldName) {
    warnedOldName = true;
    console.warn('[payments] PAYFAST_MODE is no longer read: rename it to PAYFAST_ENV (sandbox or live). Online payment stays off until then.');
  }
  const merchantId = envValue(env.PAYFAST_MERCHANT_ID);
  const securedKey = envValue(env.PAYFAST_SECURED_KEY);
  if ((mode !== 'sandbox' && mode !== 'live') || !merchantId || !securedKey) return null;
  const vercelEnv = env.VERCEL_ENV;
  if (mode === 'live' && vercelEnv && vercelEnv !== 'production') return null;
  if (mode === 'sandbox' && vercelEnv === 'production') return null;
  const apiBase = safeBase(envValue(env.PAYFAST_API_BASE) || HOSTS[mode]);
  const statusBase = safeBase(envValue(env.PAYFAST_STATUS_API_BASE) || `${HOSTS[mode]}:8443`);
  if (!apiBase || !statusBase) return null;
  const otherHost = new URL(HOSTS[mode === 'live' ? 'sandbox' : 'live']).hostname;
  if ([apiBase, statusBase].some((base) => new URL(base).hostname === otherHost)) return null;
  return { mode, merchantId, securedKey, merchantName: envValue(env.PAYFAST_MERCHANT_NAME) || 'Bharawan Di Hatti', apiBase, statusBase };
}

/** PayFast's validation hash: lowercase hex SHA-256 of "basket_id|secured key|merchant id|err_code". */
export function validationHash(config: Pick<PayfastConfig, 'securedKey' | 'merchantId'>, basketId: string, code: string): string {
  return createHash('sha256').update(`${basketId}|${config.securedKey}|${config.merchantId}|${code}`).digest('hex');
}

/** Compares a received hash with the expected one in constant time (any case, surrounding space ignored). */
export function hashMatches(expected: string, received: string | null): boolean {
  if (!received) return false;
  const a = Buffer.from(expected.toLowerCase(), 'utf8');
  const b = Buffer.from(received.trim().toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The amount as PayFast takes it: whole rupees (BDH totals are always whole rupees). */
export function payfastAmount(amount: number): string {
  if (!Number.isInteger(amount) || amount <= 0) throw new PaymentProviderError('The amount must be a positive number of whole rupees', 'bad_amount');
  return String(amount);
}

/** "2026-11-15 14:05:09" on the shop's clock. */
function karachiTime(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** The first of the given fields (in any of their spellings) with a value. */
function field(source: URLSearchParams | Record<string, unknown>, names: string[]): string | null {
  for (const name of names) {
    const value = source instanceof URLSearchParams ? source.get(name) : source[name];
    if (value !== null && value !== undefined && String(value).trim() !== '') return String(value).trim();
  }
  return null;
}

/**
 * A refusal for the payment's event log, so a sandbox run shows what to fix: the HTTP status, then
 * PayFast's own code and message fields (or those of the Cloudflare page in front of it, such as
 * "Error 523: Origin is unreachable" while PayFast's server is down). Never the token, and the
 * merchant's id and key are blanked if echoed.
 */
function refusalDetail(status: number, data: Record<string, unknown> | null, scrub: readonly string[]): string | undefined {
  const body = data && typeof data === 'object' ? data : null;
  const code = body ? field(body, ['code', 'status_code', 'err_code', 'ERR_CODE', 'errorCode', 'error_code']) : null;
  const message = body ? field(body, ['message', 'status_msg', 'err_msg', 'ERR_MSG', 'Message', 'error', 'error_description', 'title']) : null;
  let detail = [`HTTP ${status}`, code && `code ${code}`, message ?? (body ? null : 'no JSON answer')].filter(Boolean).join(': ');
  for (const secret of scrub) if (secret) detail = detail.split(secret).join('[hidden]');
  detail = detail.replace(/[^\x20-\x7e]/g, '').slice(0, 120);
  return detail || undefined;
}

async function postForm(
  url: string,
  form: Record<string, string>,
  reason: string,
  scrub: readonly string[],
  timeoutMs = TIMEOUT_MS,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(form),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new PaymentProviderError('PayFast could not be reached', `${reason}_unreachable`);
  }
  // The body may hold a token: it is parsed, never logged.
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !data || typeof data !== 'object')
    throw new PaymentProviderError(`PayFast refused the request (${response.status})`, `${reason}_refused`, refusalDetail(response.status, data, scrub));
  return data;
}

/** The customer's address as the status API's customer_ip: an IP literal, else the server's stand-in. */
function customerIp(context: StatusContext | undefined): string {
  const ip = context?.customerIp?.trim();
  return ip && isIP(ip) ? ip : SERVER_CUSTOMER_IP;
}

/** PayFast's record of one transaction, as its status API answers it. */
function readTransaction(data: Record<string, unknown>, transactionId: string | null): ProviderTransaction {
  const code = field(data, ['status_code', 'STATUS_CODE', 'err_code', 'ERR_CODE', 'code']);
  const amountText = field(data, ['transaction_amount', 'purchase_amount', 'TXNAMT', 'txnamt', 'amount', 'merchant_amount']);
  const amount = amountText !== null && /^\d+(\.\d+)?$/.test(amountText.replace(/,/g, '')) ? Number(amountText.replace(/,/g, '')) : null;
  const reference = field(data, ['basket_id', 'BASKET_ID', 'order_no']);
  return {
    found: reference !== null,
    reference,
    transactionId: field(data, ['transaction_id', 'TRANSACTION_ID']) ?? transactionId,
    paid: code !== null && SUCCESS_CODES.has(code),
    open: code !== null && OPEN_CODES.has(code),
    amount,
    currency: field(data, ['currency', 'currency_code', 'CURRENCY_CODE']),
    code,
    paymentName: field(data, ['PaymentName', 'payment_name', 'instrument_type']),
  };
}

const NOT_FOUND: ProviderTransaction = {
  found: false,
  reference: null,
  transactionId: null,
  paid: false,
  open: false,
  amount: null,
  currency: null,
  code: null,
  paymentName: null,
};

export class PayfastProvider implements PaymentProvider {
  readonly name = 'payfast' as const;
  readonly mode: 'sandbox' | 'live';
  readonly formOrigin: string;

  constructor(private readonly config: PayfastConfig) {
    this.mode = config.mode;
    this.formOrigin = new URL(config.apiBase).origin;
  }

  linkKey(): Buffer {
    return Buffer.from(hkdfSync('sha256', this.config.securedKey, Buffer.alloc(0), 'bdh app payment link v1', 32));
  }

  private get scrub(): readonly string[] {
    return [this.config.securedKey, this.config.merchantId];
  }

  async start(request: PaymentRequest): Promise<HostedPaymentForm> {
    const amount = payfastAmount(request.amount);
    const tokenResponse = await postForm(
      `${this.config.apiBase}/Ecommerce/api/Transaction/GetAccessToken`,
      { MERCHANT_ID: this.config.merchantId, SECURED_KEY: this.config.securedKey, BASKET_ID: request.reference, TXNAMT: amount, CURRENCY_CODE: 'PKR' },
      'token',
      this.scrub,
    );
    const token = field(tokenResponse, ['ACCESS_TOKEN', 'access_token']);
    if (!token) throw new PaymentProviderError('PayFast gave no access token', 'token_missing');
    return {
      action: `${this.config.apiBase}/Ecommerce/api/Transaction/PostTransaction`,
      fields: {
        MERCHANT_ID: this.config.merchantId,
        MERCHANT_NAME: this.config.merchantName,
        TOKEN: token,
        PROCCODE: '00',
        TRAN_TYPE: 'ECOMM_PURCHASE',
        BASKET_ID: request.reference,
        TXNAMT: amount,
        CURRENCY_CODE: 'PKR',
        ORDER_DATE: karachiTime(new Date()),
        TXNDESC: request.description.slice(0, 200),
        CUSTOMER_EMAIL_ADDRESS: request.customer.email ?? '',
        CUSTOMER_MOBILE_NO: request.customer.phone ?? '',
        SUCCESS_URL: request.urls.success,
        FAILURE_URL: request.urls.failure,
        CHECKOUT_URL: request.urls.notify,
        // A random value per attempt (PayFast's form carries one; it authorises nothing by itself).
        SIGNATURE: randomBytes(16).toString('hex'),
        VERSION: 'BDH-1.0',
      },
    };
  }

  readNotice(params: URLSearchParams): PaymentNotice | null {
    const reference = field(params, ['basket_id', 'BASKET_ID']);
    if (!reference) return null;
    const code = field(params, ['err_code', 'ERR_CODE']);
    const received = field(params, ['validation_hash', 'VALIDATION_HASH']);
    return {
      reference,
      transactionId: field(params, ['transaction_id', 'TRANSACTION_ID']),
      code,
      paymentName: field(params, ['PaymentName', 'payment_name', 'PAYMENT_NAME']),
      signed: code !== null && hashMatches(validationHash(this.config, reference, code), received),
      saysPaid: code !== null && SUCCESS_CODES.has(code),
      open: code !== null && OPEN_CODES.has(code),
    };
  }

  /** A bearer token for the status API (customer_ip is required by PayFast's reference). */
  private async statusToken(context: StatusContext | undefined): Promise<string> {
    const tokenResponse = await postForm(
      `${this.config.statusBase}/api/token`,
      {
        merchant_id: this.config.merchantId,
        secured_key: this.config.securedKey,
        grant_type: 'client_credentials',
        customer_ip: customerIp(context),
      },
      'status_token',
      this.scrub,
      context?.timeoutMs,
    );
    const token = field(tokenResponse, ['token', 'access_token', 'ACCESS_TOKEN']);
    if (!token) throw new PaymentProviderError('PayFast gave no status token', 'status_token_missing');
    return token;
  }

  private async statusGet(path: string, context: StatusContext | undefined): Promise<unknown> {
    const token = await this.statusToken(context);
    let response: Response;
    try {
      response = await fetch(`${this.config.statusBase}/api/transaction/${path}`, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(context?.timeoutMs ?? TIMEOUT_MS),
      });
    } catch {
      throw new PaymentProviderError('PayFast could not be reached', 'status_unreachable');
    }
    const data = (await response.json().catch(() => null)) as unknown;
    if (!response.ok || !data || typeof data !== 'object') {
      const detail = refusalDetail(
        response.status,
        data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null,
        this.scrub,
      );
      throw new PaymentProviderError(`PayFast refused the status query (${response.status})`, 'status_refused', detail);
    }
    return data;
  }

  async fetchTransaction(transactionId: string, context?: StatusContext): Promise<ProviderTransaction> {
    const data = await this.statusGet(encodeURIComponent(transactionId), context);
    // PayFast answers 200 for an unknown transaction too: its status code says what it is.
    return Array.isArray(data) ? NOT_FOUND : readTransaction(data as Record<string, unknown>, transactionId);
  }

  /**
   * PayFast's record for a basket (BDH's attempt reference), when no transaction id is known: a notice
   * that was lost and a customer who closed the tab. An answer listing several transactions gives the
   * paid one, else the last; none is "not found".
   */
  async fetchTransactionByReference(reference: string, context?: StatusContext): Promise<ProviderTransaction> {
    const data = await this.statusGet(`basket_id/${encodeURIComponent(reference)}`, context);
    const list = (Array.isArray(data) ? data : [data]).filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object');
    const records = list.map((entry) => readTransaction(entry, null)).filter((record) => record.found && record.reference === reference);
    return records.find((record) => record.paid) ?? records.at(-1) ?? NOT_FOUND;
  }
}
