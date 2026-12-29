// "What happens next?" on the order confirmation page (app/order-confirmation/[orderId]/client.tsx).
// A pickup order is collected from the shop, so its steps speak of collecting it, never of delivery.

import { paymentMethodLabel } from '@/lib/client/orders';

export interface NextStepsOrder {
  guest?: boolean;
  deliveryType?: 'delivery' | 'pickup';
  paymentMethod: string;
  /** An online payment's status (lib/payments.ts); absent for cash on delivery. */
  paymentStatus?: string;
}

export function orderNextSteps(order: NextStepsOrder): string[] {
  const pickup = order.deliveryType === 'pickup';
  return [
    order.guest ? "Keep this page's link: it is how you can see your order again" : 'You will receive a confirmation email shortly',
    pickup ? 'Our team will prepare your order for pickup' : 'Our team will prepare your order for delivery',
    pickup ? 'We will call you when it is ready to collect from the shop' : "You'll receive delivery updates via SMS or email",
    order.paymentStatus === 'paid'
      ? `Your payment was received online: nothing to pay ${pickup ? 'when you collect it' : 'on delivery'}`
      : order.paymentStatus
        ? 'Pay online to confirm the order'
        : pickup
          ? 'Pay at the shop when you collect your order'
          : `Pay via ${paymentMethodLabel(order.paymentMethod).toLowerCase()} when your order arrives`,
  ];
}
