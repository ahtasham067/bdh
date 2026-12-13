import { createHmac } from 'node:crypto';
import {
  bodyVariableCount,
  templateCheck,
  templateProblems,
  answersIn,
  DEFAULT_GRAPH_API_VERSION,
  DEFAULT_TEMPLATE_NAME,
  TEMPLATE_SHAPE,
  graphFailure,
  maskedNumber,
  statusesIn,
  confirmationMessage,
  confirmationPayload,
  readConfirmationPayload,
  replyText,
  validSignature,
  whatsappConfig,
  whatsappNumber,
} from '../whatsapp';

const SECRET = 'app-secret';

/** A payload signed the way the older two-button template's Cancel was (before milestone M0e). */
const olderCancelPayload = (secret: string, orderId: number) => {
  const key = createHmac('sha256', secret).update('bdh-whatsapp-order-confirmation').digest();
  return `cancel:${orderId}:${createHmac('sha256', key).update(`cancel:${orderId}`).digest('base64url').slice(0, 22)}`;
};
const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe('set-up', () => {
  const NAMES = [
    'WHATSAPP_TOKEN',
    'WHATSAPP_PHONE_NUMBER_ID',
    'WHATSAPP_APP_SECRET',
    'WHATSAPP_VERIFY_TOKEN',
    'WHATSAPP_API_VERSION',
    'WHATSAPP_TEMPLATE_NAME',
  ];
  it('sends once the token, phone number id and app secret are set; the verify token is for the webhook only', () => {
    for (const name of NAMES) delete process.env[name];
    const info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
    expect(whatsappConfig()).toBeNull();
    Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '123' });
    expect(whatsappConfig()).toBeNull();
    process.env.WHATSAPP_APP_SECRET = SECRET;
    expect(DEFAULT_TEMPLATE_NAME).toBe('order_confirmation_v2');
    expect(whatsappConfig()).toMatchObject({
      templateName: 'order_confirmation_v2',
      templateLanguage: 'en',
      apiBase: 'https://graph.facebook.com',
      apiVersion: DEFAULT_GRAPH_API_VERSION,
      verifyToken: '',
    });
    info.mockRestore();
  });
  it('takes another Graph API version, when it looks like one', () => {
    Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '123', WHATSAPP_APP_SECRET: SECRET, WHATSAPP_API_VERSION: 'v27.0' });
    expect(whatsappConfig()?.apiVersion).toBe('v27.0');
    process.env.WHATSAPP_API_VERSION = '../evil';
    expect(whatsappConfig()?.apiVersion).toBe(DEFAULT_GRAPH_API_VERSION);
  });
});

describe("Meta's refusals", () => {
  it('keep the code and the reason, and tell what is worth another try', () => {
    const template = graphFailure(400, {
      error: {
        message: '(#132001) Template name does not exist in the translation',
        code: 132001,
        error_data: { messaging_product: 'whatsapp', details: 'template name (order_confirmation) does not exist in en' },
        fbtrace_id: 'Abc123',
      },
    });
    expect(template).toEqual({
      status: 400,
      code: 132001,
      message:
        'Meta error 132001: (#132001) Template name does not exist in the translation template name (order_confirmation) does not exist in en (trace Abc123)',
      retryable: false,
    });
    expect(graphFailure(401, { error: { message: 'Error validating access token', code: 190, error_subcode: 463 } })).toMatchObject({
      message: 'Meta error 190/463: Error validating access token',
      retryable: false,
    });
    expect(graphFailure(400, { error: { code: 130429, message: 'Rate limit hit' } }).retryable).toBe(true);
    expect(graphFailure(503, null)).toMatchObject({ code: null, message: 'Meta answered 503: no reason given', retryable: true });
    expect(graphFailure(400, { error: { code: 100, message: 'x'.repeat(900) } }).message.length).toBe(500);
  });
  it('log a number without most of its digits', () => {
    expect(maskedNumber('923001234567')).toBe('92300****567');
    expect(maskedNumber('123')).toBe('****');
  });
});

describe('delivery reports', () => {
  const report = (status: unknown, extra: Record<string, unknown> = {}) => ({
    entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.1', status, ...extra }] } }] }],
  });
  it('reads what became of a message, with the reason when it failed', () => {
    expect(statusesIn(report('delivered'))).toEqual([{ messageId: 'wamid.1', status: 'delivered', error: null }]);
    expect(statusesIn(report('failed', { errors: [{ code: 131026, title: 'Message undeliverable', error_data: { details: 'Not on WhatsApp' } }] }))).toEqual([
      { messageId: 'wamid.1', status: 'failed', error: 'Meta error 131026: Message undeliverable Not on WhatsApp' },
    ]);
  });
  it('ignores taps, unknown statuses and junk', () => {
    expect(statusesIn(report('deleted'))).toEqual([]);
    expect(statusesIn({ entry: [{ changes: [{ value: { messages: [{ from: '92300', type: 'text' }] } }] }] })).toEqual([]);
    for (const junk of [null, 'x', { entry: 'x' }, { entry: [{ changes: [null] }] }, report('read', { id: 5 })]) expect(statusesIn(junk)).toEqual([]);
  });
});

describe('phone numbers', () => {
  it('turns Pakistani mobiles into WhatsApp ids', () => {
    expect(whatsappNumber('0300 1234567')).toBe('923001234567');
    expect(whatsappNumber('+92 324 7888628')).toBe('923247888628');
    expect(whatsappNumber('923001234567')).toBe('923001234567');
  });
  it('refuses landlines and anything else', () => {
    for (const value of ['042 1234567', '12345', '', null, 3001234567]) expect(whatsappNumber(value)).toBeNull();
  });
});

describe('button payloads', () => {
  it('reads back what it signed', () => {
    expect(readConfirmationPayload(SECRET, confirmationPayload(SECRET, 'confirm', 42))).toEqual({ action: 'confirm', orderId: 42 });
    expect(readConfirmationPayload(SECRET, confirmationPayload(SECRET, 'confirm', '7'))).toEqual({ action: 'confirm', orderId: 7 });
  });
  it("no longer reads the older template's Cancel, even signed", () => {
    expect(olderCancelPayload(SECRET, 42)).toMatch(/^cancel:42:[A-Za-z0-9_-]{22}$/);
    expect(readConfirmationPayload(SECRET, olderCancelPayload(SECRET, 42))).toBeNull();
  });
  it('refuses a changed order, a changed action, another secret and junk', () => {
    const signed = confirmationPayload(SECRET, 'confirm', 42);
    const mac = signed.split(':')[2];
    expect(readConfirmationPayload(SECRET, `confirm:43:${mac}`)).toBeNull();
    expect(readConfirmationPayload(SECRET, `cancel:42:${mac}`)).toBeNull();
    expect(readConfirmationPayload('other', signed)).toBeNull();
    for (const junk of ['confirm:42', 'confirm:42:x', `approve:42:${mac}`, `confirm:0:${mac}`, 42, null, `${signed}x`]) {
      expect(readConfirmationPayload(SECRET, junk)).toBeNull();
    }
  });
});

describe("Meta's signature", () => {
  const body = '{"entry":[]}';
  const header = `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;
  it('accepts the body signed with the app secret', () => {
    expect(validSignature(SECRET, body, header)).toBe(true);
    expect(validSignature(SECRET, body, header.toUpperCase().replace('SHA256=', 'sha256='))).toBe(true);
  });
  it('refuses another body, another secret, or no signature', () => {
    expect(validSignature(SECRET, `${body} `, header)).toBe(false);
    expect(validSignature('other', body, header)).toBe(false);
    expect(validSignature(SECRET, body, null)).toBe(false);
    expect(validSignature(SECRET, body, 'sha1=abc')).toBe(false);
  });
});

describe('the template message', () => {
  it('names the customer, the order, the delivery charge and the total, with one signed Confirm button', () => {
    const message = confirmationMessage(
      { appSecret: SECRET, templateName: 'order_confirmation_v2', templateLanguage: 'en' },
      { id: 42, name: 'Ali', deliveryCharges: 120.7, total: 1251, to: '923001234567' },
    );
    expect(message).toMatchObject({
      messaging_product: 'whatsapp',
      to: '923001234567',
      type: 'template',
      template: { name: 'order_confirmation_v2', language: { code: 'en' } },
    });
    expect(message.template.components).toHaveLength(2);
    const [body, confirm] = message.template.components;
    expect(body.parameters.map((parameter) => (parameter as { text: string }).text)).toEqual(['Ali', '#42', '₨120.70', '₨1,251']);
    expect(confirm).toMatchObject({ type: 'button', sub_type: 'quick_reply', index: '0' });
    expect(readConfirmationPayload(SECRET, (confirm.parameters[0] as { payload: string }).payload)).toEqual({ action: 'confirm', orderId: 42 });
  });

  it('says "Free" when delivery is free', () => {
    const message = confirmationMessage(
      { appSecret: SECRET, templateName: 'order_confirmation_v2', templateLanguage: 'en' },
      { id: 7, name: '', deliveryCharges: 0, total: 4000, to: '923001234567' },
    );
    expect(message.template.components[0].parameters.map((parameter) => (parameter as { text: string }).text)).toEqual(['there', '#7', 'Free', '₨4,000']);
  });
});
describe('webhook events', () => {
  const tap = (payload: unknown, from = '923001234567', type = 'button') => ({
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                type === 'button' ? { from, type, button: { payload, text: 'Confirm' } } : { from, type, interactive: { button_reply: { id: payload } } },
              ],
            },
          },
        ],
      },
    ],
  });
  it('reads quick-reply and interactive taps this shop signed', () => {
    expect(answersIn(SECRET, tap(confirmationPayload(SECRET, 'confirm', 5)))).toEqual([{ action: 'confirm', orderId: 5, from: '923001234567' }]);
    expect(answersIn(SECRET, tap(confirmationPayload(SECRET, 'confirm', 5), '923001234567', 'interactive'))).toEqual([
      { action: 'confirm', orderId: 5, from: '923001234567' },
    ]);
  });
  it('ignores a Cancel tap on a message sent with the older two-button template', () => {
    expect(answersIn(SECRET, tap(olderCancelPayload(SECRET, 5)))).toEqual([]);
    expect(answersIn(SECRET, tap(olderCancelPayload(SECRET, 5), '923001234567', 'interactive'))).toEqual([]);
  });
  it('ignores unsigned taps, text messages, statuses and junk', () => {
    expect(answersIn(SECRET, tap('confirm:5:aaaaaaaaaaaaaaaaaaaaaa'))).toEqual([]);
    expect(answersIn(SECRET, { entry: [{ changes: [{ value: { statuses: [{ id: 'wamid', status: 'read' }] } }] }] })).toEqual([]);
    expect(answersIn(SECRET, { entry: [{ changes: [{ value: { messages: [{ from: '92300', type: 'text', text: { body: 'hi' } }] } }] }] })).toEqual([]);
    expect(answersIn(SECRET, tap(confirmationPayload(SECRET, 'confirm', 5), 'not-a-number'))).toEqual([]);
    for (const junk of [null, 'x', { entry: 'x' }, { entry: [{ changes: [null] }] }]) expect(answersIn(SECRET, junk)).toEqual([]);
  });
});

it('replies in plain words', () => {
  expect(replyText(9, true)).toBe("Thank you! Your order #9 is confirmed. We'll deliver it as planned.");
  expect(replyText(9, false)).toBe('Your order #9 is already confirmed. Thank you!');
});

describe('the set-up check', () => {
  const template = (overrides: Record<string, unknown> = {}) => ({
    data: [
      {
        name: 'order_confirmation_v2',
        language: 'en',
        status: 'APPROVED',
        components: [
          { type: 'BODY', text: 'Hi {{1}}, order {{2}}: delivery {{3}}, total {{4}}. Again {{1}}.' },
          { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Confirm' }] },
        ],
        ...overrides,
      },
    ],
  });

  it('counts each positional variable once', () => {
    expect(bodyVariableCount('Hi {{1}}, {{ 2 }} and {{1}}')).toBe(2);
    expect(bodyVariableCount(undefined)).toBe(0);
  });

  it('finds the template in the configured language and checks its shape', () => {
    expect(TEMPLATE_SHAPE).toEqual({ bodyVariables: 4, quickReplies: 1 });
    const check = templateCheck(template(), 'order_confirmation_v2', 'en');
    expect(check).toEqual({ found: true, status: 'APPROVED', language: 'en', bodyVariables: 4, quickReplies: 1 });
    expect(templateProblems(check, 'order_confirmation_v2')).toEqual([]);
  });

  it('names what is wrong: another language, not approved, the old three variables, the older two buttons', () => {
    expect(templateProblems(templateCheck(template(), 'order_confirmation_v2', 'en_US'), 'order_confirmation_v2')[0]).toContain(
      'was not found in the language "en_US"',
    );
    const pending = templateCheck(template({ status: 'PENDING' }), 'order_confirmation_v2', 'en');
    expect(templateProblems(pending, 'order_confirmation_v2')).toEqual([expect.stringContaining('is PENDING')]);
    const old = templateCheck(
      template({
        components: [
          { type: 'BODY', text: '{{1}} {{2}} {{3}}' },
          {
            type: 'BUTTONS',
            buttons: [
              { type: 'QUICK_REPLY', text: 'Confirm' },
              { type: 'QUICK_REPLY', text: 'Cancel' },
            ],
          },
        ],
      }),
      'order_confirmation_v2',
      'en',
    );
    expect(templateProblems(old, 'order_confirmation_v2')).toEqual([
      expect.stringContaining('has 3 variables'),
      'The template has 2 quick-reply buttons; it needs 1 (Confirm).',
    ]);
  });
});
