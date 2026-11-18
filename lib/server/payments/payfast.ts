import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { PaymentProviderError, type HostedPaymentForm, type PaymentNotice, type PaymentProvider, type PaymentRequest, type ProviderTransaction } from './types';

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

const HOSTS = { sandbox: 'https://ipguat.apps.net.pk', live: 'https://ipg1.apps.net.pk' } as const;
/** PayFast's codes for a processed payment. */
const SUCCESS_CODES = new Set(['000', '00']);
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

/**
 * The configuration from the environment, or null (online payments off) when it is missing or unsafe:
 * live keys outside Vercel's production, or sandbox keys in it (a sandbox "payment" must never approve a
 * real order).
 */
export function payfastConfig(env: Record<string, string | undefined> = process.env): PayfastConfig | null {
  // Off unless switched on (PAYFAST_ENABLED=true), whatever keys are set: the shop turns online payment
  // on when PayFast has approved it.
  if (env.PAYFAST_ENABLED?.trim() !== 'true') return null;
  const mode = env.PAYFAST_MODE?.trim();
  const merchantId = env.PAYFAST_MERCHANT_ID?.trim();
  const securedKey = env.PAYFAST_SECURED_KEY?.trim();
  if ((mode !== 'sandbox' && mode !== 'live') || !merchantId || !securedKey) return null;
  const vercelEnv = env.VERCEL_ENV;
  if (mode === 'live' && vercelEnv && vercelEnv !== 'production') return null;
  if (mode === 'sandbox' && vercelEnv === 'production') return null;
  const apiBase = safeBase(env.PAYFAST_API_BASE?.trim() || HOSTS[mode]);
  const statusBase = safeBase(env.PAYFAST_STATUS_API_BASE?.trim() || `${HOSTS[mode]}:8443`);
  if (!apiBase || !statusBase) return null;
  return { mode, merchantId, securedKey, merchantName: env.PAYFAST_MERCHANT_NAME?.trim() || 'Bharawan Di Hatti', apiBase, statusBase };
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

async function postForm(url: string, form: Record<string, string>, reason: string): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(form),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new PaymentProviderError('PayFast could not be reached', `${reason}_unreachable`);
  }
  // The body may hold a token: it is parsed, never logged.
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !data || typeof data !== 'object')
    throw new PaymentProviderError(`PayFast refused the request (${response.status})`, `${reason}_refused`);
  return data;
}

export class PayfastProvider implements PaymentProvider {
  readonly name = 'payfast' as const;
  readonly mode: 'sandbox' | 'live';
  readonly formOrigin: string;

  constructor(private readonly config: PayfastConfig) {
    this.mode = config.mode;
    this.formOrigin = new URL(config.apiBase).origin;
  }

  async start(request: PaymentRequest): Promise<HostedPaymentForm> {
    const amount = payfastAmount(request.amount);
    const tokenResponse = await postForm(
      `${this.config.apiBase}/Ecommerce/api/Transaction/GetAccessToken`,
      { MERCHANT_ID: this.config.merchantId, SECURED_KEY: this.config.securedKey, BASKET_ID: request.reference, TXNAMT: amount, CURRENCY_CODE: 'PKR' },
      'token',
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
    };
  }

  async fetchTransaction(transactionId: string): Promise<ProviderTransaction> {
    const tokenResponse = await postForm(
      `${this.config.statusBase}/api/token`,
      { merchant_id: this.config.merchantId, secured_key: this.config.securedKey, grant_type: 'client_credentials' },
      'status_token',
    );
    const token = field(tokenResponse, ['token', 'access_token', 'ACCESS_TOKEN']);
    if (!token) throw new PaymentProviderError('PayFast gave no status token', 'status_token_missing');
    let response: Response;
    try {
      response = await fetch(`${this.config.statusBase}/api/transaction/${encodeURIComponent(transactionId)}`, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new PaymentProviderError('PayFast could not be reached', 'status_unreachable');
    }
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !data || typeof data !== 'object')
      throw new PaymentProviderError(`PayFast refused the status query (${response.status})`, 'status_refused');
    // PayFast answers 200 for an unknown transaction too: its status code says what it is.
    const code = field(data, ['status_code', 'STATUS_CODE', 'err_code', 'ERR_CODE', 'code']);
    const amountText = field(data, ['transaction_amount', 'purchase_amount', 'TXNAMT', 'amount', 'merchant_amount']);
    const amount = amountText !== null && /^\d+(\.\d+)?$/.test(amountText.replace(/,/g, '')) ? Number(amountText.replace(/,/g, '')) : null;
    const reference = field(data, ['basket_id', 'BASKET_ID', 'order_no']);
    return {
      found: reference !== null,
      reference,
      transactionId: field(data, ['transaction_id', 'TRANSACTION_ID']) ?? transactionId,
      paid: code !== null && SUCCESS_CODES.has(code),
      amount,
      currency: field(data, ['currency', 'currency_code', 'CURRENCY_CODE']),
      code,
      paymentName: field(data, ['PaymentName', 'payment_name', 'instrument_type']),
    };
  }
}
