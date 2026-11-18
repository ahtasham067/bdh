import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, UserFacingError } from '@/lib/client/errors';

// Order statuses, labels and the status change, shared by the admin's order list and order page.

export const ORDER_STATUSES = [
  { value: 'pending', label: 'Pending' },
  // Confirmed by the customer on WhatsApp, or a manual order staff took (added after the port).
  { value: 'approved', label: 'Approved' },
  { value: 'on-the-way', label: 'On the way' },
  { value: 'delivered', label: 'Delivered' },
] as const;

/** A stored status as the select knows it (older rows say `on_the_way`). */
export function normalizeOrderStatus(status: string | null | undefined): string {
  const value = (status || 'pending').toLowerCase();
  return value === 'on_the_way' ? 'on-the-way' : value;
}

const PAYMENT_METHODS: Record<string, string> = {
  cod: 'Cash on delivery',
  // Online, through PayFast (lib/payments.ts).
  payfast_card: 'Card / bank account (PayFast)',
  payfast_easypaisa: 'Easypaisa (PayFast)',
  payfast_jazzcash: 'JazzCash (PayFast)',
};

export function paymentMethodLabel(method: string | null | undefined): string {
  if (!method) return 'Not specified';
  const key = method.toLowerCase();
  return (Object.hasOwn(PAYMENT_METHODS, key) ? PAYMENT_METHODS[key] : null) ?? method.charAt(0).toUpperCase() + method.slice(1);
}

const ORDER_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Karachi',
});

const ORDER_DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' });

/** "5 Jan 2026, 3:00 pm", in the shop's time zone (orders are stored in UTC). */
export function formatOrderTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : ORDER_TIME.format(date);
}

/** "5 Jan 2026", in the shop's time zone. */
export function formatOrderDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : ORDER_DAY.format(date);
}

/** Saves a new status; throws a UserFacingError with a readable message when it fails. */
export async function saveOrderStatus(orderId: string | number, status: string): Promise<void> {
  const response = await authFetch('admin', `/api/orders/${orderId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, { action: 'update the order status' }));
}
