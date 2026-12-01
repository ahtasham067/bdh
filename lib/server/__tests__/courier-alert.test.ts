import { courierAlertEmail, courierAlertRecipient, sendCourierAlert } from '../courier-alert';

// The shop's alert when a Leopards booking fails or a parcel comes back: only the order number, what
// happened and the link; Resend is a stub here (no email leaves a test).
const sent: Record<string, unknown>[] = [];
jest.mock('../email', () => ({
  resendClient: () => ({ emails: { send: async (message: Record<string, unknown>) => (sent.push(message), { error: null }) } }),
  emailFrom: (name: string) => `${name} <alerts@example.test>`,
  contactRecipient: () => process.env.CONTACT_EMAIL_TO ?? null,
}));

beforeEach(() => {
  sent.length = 0;
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.COURIER_ALERT_EMAIL_TO;
  delete process.env.CONTACT_EMAIL_TO;
});

describe('courier alerts', () => {
  test('go to COURIER_ALERT_EMAIL_TO, else the contact address, else nowhere', () => {
    expect(courierAlertRecipient({ COURIER_ALERT_EMAIL_TO: ' alerts@example.test ' })).toBe('alerts@example.test');
    process.env.CONTACT_EMAIL_TO = 'shop@example.test';
    expect(courierAlertRecipient({})).toBe('shop@example.test');
    delete process.env.CONTACT_EMAIL_TO;
    expect(courierAlertRecipient({})).toBeNull();
  });

  test('a failed booking: the order number, the reason and the link; the order stays Approved', () => {
    const email = courierAlertEmail({ kind: 'booking_failed', orderId: 42, reason: "Leopards didn't answer in time." }, 'https://shop.test/admin/orders/42');
    expect(email.subject).toBe('Order #42: Leopards booking failed');
    expect(email.text).toContain("failed: Leopards didn't answer in time.");
    expect(email.text).toContain('still Approved');
    expect(email.text).toContain('Retry booking');
    expect(email.text).toContain('https://shop.test/admin/orders/42');
  });

  test('a returned parcel says so', () => {
    expect(courierAlertEmail({ kind: 'returned', orderId: 7, reason: 'Returned to shipper' }, 'u').subject).toBe('Order #7: Leopards is returning the parcel');
  });

  test('sent through Resend when an address is set; nothing (and no error) without one', async () => {
    process.env.COURIER_ALERT_EMAIL_TO = 'alerts@example.test';
    await sendCourierAlert({ kind: 'booking_failed', orderId: 9, reason: 'refused' });
    expect(sent).toEqual([expect.objectContaining({ to: 'alerts@example.test', subject: 'Order #9: Leopards booking failed' })]);
    delete process.env.COURIER_ALERT_EMAIL_TO;
    await expect(sendCourierAlert({ kind: 'booking_failed', orderId: 10, reason: 'refused' })).resolves.toBeUndefined();
    expect(sent).toHaveLength(1);
  });
});
