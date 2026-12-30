import 'server-only';
import type { OnlineMethod } from '@/lib/payments';

// The payment layer's contract (docs/PAYMENTS.md): the backend speaks to a provider only through this,
// so another gateway is one more adapter. A provider takes the customer to its hosted page; BDH never
// sees card numbers, CVVs or wallet PINs.

/** What the backend asks a provider to charge: always the order's own total, worked out by the server. */
export interface PaymentRequest {
  /** BDH's reference for this attempt (payments.basket_id), echoed back by the provider. */
  reference: string;
  /** Whole rupees: the order's total as stored (lib/bill.ts rounds only the final total). */
  amount: number;
  description: string;
  method: OnlineMethod;
  customer: { email: string | null; phone: string | null };
  /** Where the provider sends the customer (success, failure) and its own notice (notify). */
  urls: { success: string; failure: string; notify: string };
}

/** A form the browser posts to the provider's hosted page. */
export interface HostedPaymentForm {
  action: string;
  fields: Record<string, string>;
}

/** A notice from the provider (its server's call, or the customer's return), as received. */
export interface PaymentNotice {
  reference: string;
  transactionId: string | null;
  code: string | null;
  /** The instrument the customer actually used ("Card", "Easypaisa"...), when the provider says. */
  paymentName: string | null;
  /** Whether the notice's signature matches (keyed on the merchant's secret). */
  signed: boolean;
  /** The provider says the payment went through (only believed once fetchTransaction agrees). */
  saysPaid: boolean;
  /** The provider says it isn't finished yet (pending, timed out at the bank): neither paid nor failed. */
  open: boolean;
}

/** The provider's own record of a transaction (its status API), the only source a payment is believed from. */
export interface ProviderTransaction {
  found: boolean;
  reference: string | null;
  transactionId: string | null;
  paid: boolean;
  /** Not finished at the provider (pending): the attempt stays open. */
  open: boolean;
  amount: number | null;
  currency: string | null;
  code: string | null;
  paymentName: string | null;
}

/** The header a payment route handler passes the customer's address on in (to the in-process backend only). */
export const CUSTOMER_IP_HEADER = 'x-bdh-customer-ip';
/** The origin the customer is on, passed the same way (a Vercel Preview's PayFast return comes back to it). */
export const SITE_ORIGIN_HEADER = 'x-bdh-site-origin';

/** Set when the mobile app calls (`X-App-Platform`): an attempt it starts opens and returns through ./app.ts. */
export const APP_PAYMENT_HEADER = 'x-bdh-app-payment';

/** Who a status query is for: the customer's IP when a customer is behind it (PayFast asks for one). */
export interface StatusContext {
  customerIp?: string | null;
  /** A shorter wait than usual (the deadline check, while a customer may be waiting). */
  timeoutMs?: number;
}

export interface PaymentProvider {
  readonly name: 'payfast';
  /** sandbox or live: shown to the admin, never mixed. */
  readonly mode: 'sandbox' | 'live';
  /** The origin the checkout's form posts to (the CSP's form-action allows only it). */
  readonly formOrigin: string;
  start(request: PaymentRequest): Promise<HostedPaymentForm>;
  /** 32 bytes derived from the provider's secret (which they don't reveal), to seal the app's payment links (./app.ts). */
  linkKey(): Buffer;
  /** Reads a notice's parameters; null when it isn't one (no reference). */
  readNotice(params: URLSearchParams): PaymentNotice | null;
  fetchTransaction(transactionId: string, context?: StatusContext): Promise<ProviderTransaction>;
  /** The provider's record for one of BDH's attempt references, when no transaction id is known. */
  fetchTransactionByReference(reference: string, context?: StatusContext): Promise<ProviderTransaction>;
}

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    readonly reason: string,
    /** The provider's own code and message for a refusal, cleaned of keys and tokens (for the event log). */
    readonly detail?: string,
  ) {
    super(message);
  }
}
