import { orderNextSteps } from '../order-next-steps';

describe('orderNextSteps', () => {
  it('keeps the delivery steps for a delivered cash order', () => {
    expect(orderNextSteps({ guest: true, deliveryType: 'delivery', paymentMethod: 'cod' })).toEqual([
      "Keep this page's link: it is how you can see your order again",
      'Our team will prepare your order for delivery',
      "You'll receive delivery updates via SMS or email",
      'Pay via cash on delivery when your order arrives',
    ]);
  });

  it('reads older orders without a delivery type as delivery', () => {
    expect(orderNextSteps({ paymentMethod: 'cod' })[1]).toBe('Our team will prepare your order for delivery');
  });

  it('speaks of collecting a pickup order, never of delivery', () => {
    const steps = orderNextSteps({ deliveryType: 'pickup', paymentMethod: 'cod' });
    expect(steps).toEqual([
      'You will receive a confirmation email shortly',
      'Our team will prepare your order for pickup',
      'We will call you when it is ready to collect from the shop',
      'Pay at the shop when you collect your order',
    ]);
    expect(steps.join(' ')).not.toMatch(/deliver|arrives/i);
  });

  it('says a paid order has nothing left to pay, the way it is handed over', () => {
    expect(orderNextSteps({ deliveryType: 'pickup', paymentMethod: 'payfast_card', paymentStatus: 'paid' })[3]).toBe(
      'Your payment was received online: nothing to pay when you collect it',
    );
    expect(orderNextSteps({ deliveryType: 'delivery', paymentMethod: 'payfast_card', paymentStatus: 'paid' })[3]).toBe(
      'Your payment was received online: nothing to pay on delivery',
    );
  });

  it('asks for the online payment while it is still due', () => {
    expect(orderNextSteps({ deliveryType: 'pickup', paymentMethod: 'payfast_card', paymentStatus: 'pending_payment' })[3]).toBe(
      'Pay online to confirm the order',
    );
  });
});
