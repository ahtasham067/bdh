import { createHmac } from 'node:crypto';
import {
  answersIn,
  confirmationMessage,
  confirmationPayload,
  readConfirmationPayload,
  replyText,
  validSignature,
  whatsappConfig,
  whatsappNumber,
} from '../whatsapp';

const SECRET = 'app-secret';
const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe('set-up', () => {
  it('is off until the token, phone number id, app secret and verify token are all set', () => {
    for (const name of ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN']) delete process.env[name];
    expect(whatsappConfig()).toBeNull();
    Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '123', WHATSAPP_APP_SECRET: SECRET });
    expect(whatsappConfig()).toBeNull();
    process.env.WHATSAPP_VERIFY_TOKEN = 'v';
    expect(whatsappConfig()).toMatchObject({ templateName: 'order_confirmation', templateLanguage: 'en', apiBase: 'https://graph.facebook.com' });
  });
});

describe('phone numbers', () => {
  it('turns Pakistani mobiles into WhatsApp ids', () => {
    expect(whatsappNumber('0300 1234567')).toBe('923001234567');
    expect(whatsappNumber('+92 326 7888628')).toBe('923267888628');
    expect(whatsappNumber('923001234567')).toBe('923001234567');
  });
  it('refuses landlines and anything else', () => {
    for (const value of ['042 1234567', '12345', '', null, 3001234567]) expect(whatsappNumber(value)).toBeNull();
  });
});

describe('button payloads', () => {
  it('reads back what it signed', () => {
    expect(readConfirmationPayload(SECRET, confirmationPayload(SECRET, 'confirm', 42))).toEqual({ action: 'confirm', orderId: 42 });
    expect(readConfirmationPayload(SECRET, confirmationPayload(SECRET, 'cancel', '7'))).toEqual({ action: 'cancel', orderId: 7 });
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
  it('names the customer, the order and the total, with signed Confirm and Cancel buttons', () => {
    const message = confirmationMessage({ appSecret: SECRET, templateName: 'order_confirmation', templateLanguage: 'en' }, { id: 42, name: 'Ali', total: 1250, to: '923001234567' });
    expect(message).toMatchObject({ messaging_product: 'whatsapp', to: '923001234567', type: 'template', template: { name: 'order_confirmation', language: { code: 'en' } } });
    const [body, confirm, cancel] = message.template.components;
    expect(body.parameters.map((parameter) => (parameter as { text: string }).text)).toEqual(['Ali', '#42', expect.stringContaining('1,250')]);
    expect(readConfirmationPayload(SECRET, (confirm.parameters[0] as { payload: string }).payload)).toEqual({ action: 'confirm', orderId: 42 });
    expect(readConfirmationPayload(SECRET, (cancel.parameters[0] as { payload: string }).payload)).toEqual({ action: 'cancel', orderId: 42 });
  });
});

describe('webhook events', () => {
  const tap = (payload: unknown, from = '923001234567', type = 'button') => ({
    entry: [{ changes: [{ value: { messages: [type === 'button' ? { from, type, button: { payload, text: 'Confirm' } } : { from, type, interactive: { button_reply: { id: payload } } }] } }] }],
  });
  it('reads quick-reply and interactive taps this shop signed', () => {
    expect(answersIn(SECRET, tap(confirmationPayload(SECRET, 'confirm', 5)))).toEqual([{ action: 'confirm', orderId: 5, from: '923001234567' }]);
    expect(answersIn(SECRET, tap(confirmationPayload(SECRET, 'cancel', 5), '923001234567', 'interactive'))).toEqual([{ action: 'cancel', orderId: 5, from: '923001234567' }]);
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
  expect(replyText('confirm', 9, true)).toBe("Thank you! Your order #9 is confirmed. We'll deliver it as planned.");
  expect(replyText('confirm', 9, false)).toBe('Your order #9 is already confirmed. Thank you!');
  expect(replyText('cancel', 9, true)).toContain('0326 7888 628');
});
