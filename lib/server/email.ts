import 'server-only';
import { Resend } from 'resend';

// Outgoing email (Resend): the password-reset link and the contact form.
// EMAIL_FROM is the sender on a domain verified in Resend (e.g. "Bharawan Di Hatti
// <no-reply@example.com>"); without it, Resend's test sender, which only delivers to the Resend
// account's own address (enough for local development, never for production).
// CONTACT_EMAIL_TO receives the contact form.

const TEST_SENDER = 'onboarding@resend.dev';

export function resendClient(): Resend | null {
  const key = process.env.RESEND_API_KEY;
  if (!key || key === 'your_resend_api_key_here') return null;
  return new Resend(key);
}

/** The From header: EMAIL_FROM, else `name <Resend's test sender>`. */
export function emailFrom(name: string): string {
  const configured = process.env.EMAIL_FROM?.trim();
  return configured || `${name} <${TEST_SENDER}>`;
}

/** Who receives the contact form; null when CONTACT_EMAIL_TO isn't set. */
export function contactRecipient(): string | null {
  return process.env.CONTACT_EMAIL_TO?.trim() || null;
}
