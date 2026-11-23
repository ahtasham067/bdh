// Delivered is final (the mobile app's contract, milestone M0b): once an order is delivered, nothing
// about it changes again: status, amounts, payment method, delivery time, delivery charge or pin. The
// backend refuses the change (controllers/orders.ts `update`), the database too (the trigger
// orders_delivered_final, 20261123000001), and the admin pages disable the status select. Shared by
// the backend and the admin pages, so all three agree.

export const DELIVERED_FINAL_MESSAGE = "This order is delivered, so it can't be changed.";

/** Whether a stored status is Delivered, whatever its case or spacing (as the database checks it). */
export function isDeliveredStatus(status: string | null | undefined): boolean {
  return typeof status === 'string' && status.trim().toLowerCase() === 'delivered';
}
