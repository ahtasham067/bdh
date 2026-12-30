import 'server-only';
import { after } from 'next/server';
import { autoBookOrder } from '@/lib/server/backend/courier-store';
import { conversionsApiEnabled, sendPurchaseEvent, type BrowserContext } from '@/lib/server/meta-capi';
import { queueOrderPush } from '@/lib/server/push';
import { isAppOrder } from './app';

/** No browser behind the call (PayFast's notice, the deadline check): nothing to match Meta's Purchase on. */
export const NO_BROWSER: BrowserContext = { ip: null, userAgent: null, fbp: null, fbc: null, sourceUrl: null };

/**
 * For an order just paid (once: only the call that paid it gets "paid"): Meta's server Purchase, the
 * mobile app's pushes (placed, then confirmed: paid means Approved; docs/PUSH.md), and the automatic
 * courier booking (docs/COURIER.md: an Approved order is booked; it never throws).
 */
export function whenPaid(data: unknown, context: BrowserContext): void {
  const result = data as { outcome?: string; orderId?: string | null } | null;
  if (result?.outcome !== 'paid' || !result.orderId) return;
  const orderId = result.orderId;
  // The mobile app's orders get no Purchase, as when they pay cash (app/api/orders/route.ts). This request
  // is PayFast's or a browser's, without the app's header, so the payment log says where the order is from.
  if (conversionsApiEnabled())
    after(async () => {
      if (!(await isAppOrder(orderId))) await sendPurchaseEvent(orderId, context);
    });
  queueOrderPush(orderId, ['placed', 'confirmed']);
  after(() => autoBookOrder(orderId));
}
