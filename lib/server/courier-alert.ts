import 'server-only';
import { absoluteUrl } from '@/lib/site';
import { contactRecipient, emailFrom, resendClient } from '@/lib/server/email';

// The shop is emailed when an order's parcel needs a person (docs/COURIER.md, "Tracking"): an automatic
// Leopards booking that failed (the order stays Approved; the order page has Retry booking), and a parcel
// Leopards is sending back. To COURIER_ALERT_EMAIL_TO, else CONTACT_EMAIL_TO, through Resend. Only the order
// number, what happened and the link to the order: never the customer's name, phone or address. Never
// throws: an alert that can't go out is logged, and the order page shows the same thing.

export type CourierAlertKind = 'booking_failed' | 'returned';

export interface CourierAlert {
  kind: CourierAlertKind;
  orderId: number;
  /** What went wrong, in Leopards' or our words (already without phone numbers or emails). */
  reason: string;
}

/** Who receives the alerts; null when neither address is set. */
export function courierAlertRecipient(env: Record<string, string | undefined> = process.env): string | null {
  return env.COURIER_ALERT_EMAIL_TO?.trim() || contactRecipient();
}

/** The alert's subject and text. */
export function courierAlertEmail(alert: CourierAlert, orderUrl: string): { subject: string; text: string } {
  const reason = alert.reason.replace(/\s+/g, ' ').trim().slice(0, 500) || 'no reason given';
  if (alert.kind === 'returned') {
    return {
      subject: `Order #${alert.orderId}: Leopards is returning the parcel`,
      text: [
        `Leopards marked the parcel of order #${alert.orderId} as returned (${reason}).`,
        'The order keeps its status: call the customer, then update the order.',
        '',
        `Order: ${orderUrl}`,
      ].join('\n'),
    };
  }
  return {
    subject: `Order #${alert.orderId}: Leopards booking failed`,
    text: [
      `The automatic Leopards booking of order #${alert.orderId} failed: ${reason}`,
      'The order is still Approved. Open it, fix what the message says if needed, then press "Retry booking".',
      '',
      `Order: ${orderUrl}`,
    ].join('\n'),
  };
}

/** Sends one alert (best effort). */
export async function sendCourierAlert(alert: CourierAlert): Promise<void> {
  try {
    const to = courierAlertRecipient();
    const resend = resendClient();
    if (!to || !resend) {
      console.warn(`[courier] order ${alert.orderId}: ${alert.kind} alert not emailed (set RESEND_API_KEY and COURIER_ALERT_EMAIL_TO)`);
      return;
    }
    const { subject, text } = courierAlertEmail(alert, absoluteUrl(`/admin/orders/${alert.orderId}`));
    const { error } = await resend.emails.send({ from: emailFrom('BDH courier alerts'), to, subject, text });
    if (error) console.warn(`[courier] order ${alert.orderId}: ${alert.kind} alert not sent (${error.name ?? 'error'})`);
    else console.info(`[courier] order ${alert.orderId}: ${alert.kind} alert emailed`);
  } catch (error) {
    console.warn(`[courier] order ${alert.orderId}: ${alert.kind} alert failed (${error instanceof Error ? error.name : 'error'})`);
  }
}
