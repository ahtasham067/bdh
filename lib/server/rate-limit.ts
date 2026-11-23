import 'server-only';
import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/server/supabase';

// Brute-force and abuse protection for the Next route handlers: counters in Postgres
// (public.rate_limits, 20261001000001_production_hardening), which every serverless instance
// shares. Keys hold a hash of the IP or account, never the value itself.

export interface RateRule {
  name: string;
  limit: number;
  windowSeconds: number;
  /** Counted per client address (scaled by RATE_LIMIT_IP_SCALE); otherwise per account or session. */
  perIp?: boolean;
  /** What the 429 tells people, when TOO_MANY_MESSAGE doesn't fit. */
  message?: string;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const GUEST_ORDERS_MESSAGE = 'Too many orders from this phone number or network. Please try again later, or call or WhatsApp us to order.';

export const RATE_RULES = {
  /** Login attempts from one address (customer and admin logins). */
  loginIp: { name: 'login-ip', limit: 30, windowSeconds: 15 * MINUTE, perIp: true },
  /** Failed logins of one account; a successful login clears them. */
  loginAccount: { name: 'login-account', limit: 10, windowSeconds: 15 * MINUTE },
  register: { name: 'register-ip', limit: 10, windowSeconds: HOUR, perIp: true },
  resetRequestIp: { name: 'reset-request-ip', limit: 5, windowSeconds: HOUR, perIp: true },
  /** Reset emails to one address, so nobody can flood someone's inbox. */
  resetRequestEmail: { name: 'reset-request-email', limit: 3, windowSeconds: HOUR },
  /** Reset and change password, and closing an account (each checks a password). */
  password: { name: 'password-ip', limit: 10, windowSeconds: HOUR, perIp: true },
  contact: { name: 'contact-ip', limit: 5, windowSeconds: HOUR, perIp: true },
  orderIp: { name: 'order-ip', limit: 30, windowSeconds: HOUR, perIp: true },
  /** Orders placed with one session. */
  orderSession: { name: 'order-session', limit: 20, windowSeconds: HOUR },
  /** Guest orders (no account) from one address, on top of orderIp. */
  guestOrderIp: { name: 'guest-order-ip', limit: 10, windowSeconds: HOUR, perIp: true, message: GUEST_ORDERS_MESSAGE },
  /**
   * Guest orders placed for one phone number: checked before the order and counted only once it is
   * placed, so failed attempts can't use up someone else's number.
   */
  guestOrderPhone: { name: 'guest-order-phone', limit: 5, windowSeconds: DAY, message: GUEST_ORDERS_MESSAGE },
  /** Place searches at checkout (Google Places, paid per request): typing asks once per pause. */
  placesIp: {
    name: 'places-ip',
    limit: 300,
    windowSeconds: HOUR,
    perIp: true,
    message: 'Too many place searches. Please wait a few minutes, or set your location on the map.',
  },
  /**
   * Online payments (docs/PAYMENTS.md): attempts started, results and statuses asked for, from one
   * address. Generous: mobile networks put many customers behind one address, and the result page asks
   * a few times while PayFast confirms.
   */
  paymentIp: { name: 'payment-ip', limit: 120, windowSeconds: HOUR, perIp: true },
  /** PayFast's notices, per sending address: generous (one shop's traffic), but not a flood. */
  paymentNotifyIp: { name: 'payment-notify-ip', limit: 600, windowSeconds: HOUR, perIp: true },
  /** A customer's saved addresses: added and removed. */
  addressesIp: { name: 'addresses-ip', limit: 60, windowSeconds: HOUR, perIp: true },
  /** Cart quotes priced at a delivery pin: each may ask Google Routes for a road distance (billed per request). */
  quoteLocationIp: {
    name: 'quote-location-ip',
    limit: 120,
    windowSeconds: HOUR,
    perIp: true,
    message: 'Too many delivery price checks. Please wait a few minutes and try again.',
  },
} satisfies Record<string, RateRule>;

export const TOO_MANY_MESSAGE = 'Too many attempts. Please wait a few minutes and try again.';

/**
 * The client's address: Vercel sets x-real-ip and puts it first in x-forwarded-for (a client can't
 * choose either there). Elsewhere the first forwarded hop, else "unknown" (all such callers share one
 * counter, which errs on the side of limiting).
 */
export function clientIp(request: Request): string {
  const real = request.headers.get('x-real-ip')?.trim();
  if (real) return real;
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || 'unknown';
}

/** The counter's key: the rule and a hash of who it counts (an IP, an email, a username, a token). */
export function rateKey(rule: RateRule, subject: string): string {
  const digest = createHash('sha256').update(subject.trim().toLowerCase()).digest('hex').slice(0, 32);
  return `${rule.name}:${digest}`;
}

/**
 * A rule's limit. The test stack sets RATE_LIMIT_IP_SCALE (all its traffic comes from one address);
 * production leaves it unset. Per-account and per-session limits are never scaled.
 */
export function effectiveLimit(rule: RateRule, env: Record<string, string | undefined> = process.env): number {
  const scale = Number(env.RATE_LIMIT_IP_SCALE);
  return rule.perIp && Number.isFinite(scale) && scale > 1 ? Math.round(rule.limit * scale) : rule.limit;
}

async function call(fn: 'rate_limit_hit' | 'rate_limit_blocked', rule: RateRule, subject: string): Promise<boolean | null> {
  const { data, error } = await supabaseAdmin().rpc(fn, {
    p_key: rateKey(rule, subject),
    p_limit: effectiveLimit(rule),
    p_window_seconds: rule.windowSeconds,
  });
  if (error) {
    // The limiter never takes the site down: a database hiccup lets the request through (logged).
    console.error('[rate-limit] could not check', rule.name, error.message);
    return null;
  }
  return data as boolean;
}

/** Counts a hit; true while within the limit. */
export async function hitRate(rule: RateRule, subject: string): Promise<boolean> {
  return (await call('rate_limit_hit', rule, subject)) ?? true;
}

/** Whether the limit is already used up (without counting a hit). */
export async function isRateBlocked(rule: RateRule, subject: string): Promise<boolean> {
  return (await call('rate_limit_blocked', rule, subject)) ?? false;
}

/** Forgets a counter (a successful login clears the account's failed attempts). */
export async function clearRate(rule: RateRule, subject: string): Promise<void> {
  const { error } = await supabaseAdmin().rpc('rate_limit_clear', { p_key: rateKey(rule, subject) });
  if (error) console.error('[rate-limit] could not clear', rule.name, error.message);
}

/** The 429 for a rule: a message for people, and when to try again. */
export function tooManyRequests(rule: RateRule): Response {
  return NextResponse.json(
    { message: rule.message ?? TOO_MANY_MESSAGE, error: 'Too Many Requests' },
    { status: 429, headers: { 'Retry-After': String(rule.windowSeconds) } },
  );
}

/** Counts a hit for the request's IP (or `subject`); the 429 when over the limit, else null. */
export async function limitRequest(request: Request, rule: RateRule, subject: string = clientIp(request)): Promise<Response | null> {
  return (await hitRate(rule, subject)) ? null : tooManyRequests(rule);
}
