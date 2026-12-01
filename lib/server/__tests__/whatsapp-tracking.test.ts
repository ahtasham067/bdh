import { trackingMessage, trackingTemplateName, trackingTemplateProblems, TRACKING_TEMPLATE_SHAPE } from '../whatsapp';

// The customer's WhatsApp with the tracking number (lib/server/whatsapp.ts): the template message, and
// the admin's check that the approved template has the parts the code sends. Pure: nothing is sent here.

afterEach(() => {
  delete process.env.WHATSAPP_TRACKING_TEMPLATE_NAME;
});

const template = (overrides: Record<string, unknown> = {}) => ({
  data: [
    {
      name: 'order_tracking',
      language: 'en',
      status: 'APPROVED',
      components: [
        { type: 'BODY', text: 'Hi {{1}}, your order #{{2}} is on its way. Tracking number: {{3}}.' },
        { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Track your parcel', url: 'https://shop.test/track?cn={{1}}' }] },
      ],
      ...overrides,
    },
  ],
});

describe('the tracking number message', () => {
  test('name, order number and tracking number in the body; the button ends with the tracking number', () => {
    expect(trackingMessage({ templateLanguage: 'en' }, { to: '923001234567', name: 'Sara', orderId: 42, trackingNumber: 'LE123' })).toEqual({
      messaging_product: 'whatsapp',
      to: '923001234567',
      type: 'template',
      template: {
        name: 'order_tracking',
        language: { code: 'en' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Sara' },
              { type: 'text', text: '42' },
              { type: 'text', text: 'LE123' },
            ],
          },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'LE123' }] },
        ],
      },
    });
  });

  test('a customer without a name is greeted all the same; the template name can be changed', () => {
    process.env.WHATSAPP_TRACKING_TEMPLATE_NAME = 'bdh_tracking';
    const message = trackingMessage({ templateLanguage: 'en_US' }, { to: '92300', name: '', orderId: 1, trackingNumber: 'X' });
    expect(trackingTemplateName()).toBe('bdh_tracking');
    expect(message.template).toMatchObject({ name: 'bdh_tracking', language: { code: 'en_US' } });
    expect(message.template.components[0].parameters[0]).toEqual({ type: 'text', text: 'there' });
  });

  test("the admin's check: approved, 3 variables, 1 website button; each problem named", () => {
    expect(TRACKING_TEMPLATE_SHAPE).toEqual({ bodyVariables: 3, urlButtons: 1 });
    expect(trackingTemplateProblems(template(), 'order_tracking', 'en')).toEqual([]);
    expect(trackingTemplateProblems({ data: [] }, 'order_tracking', 'en')).toEqual([expect.stringContaining('was not found')]);
    expect(trackingTemplateProblems(template({ status: 'PENDING' }), 'order_tracking', 'en')).toEqual([expect.stringContaining('is PENDING')]);
    expect(trackingTemplateProblems(template({ components: [{ type: 'BODY', text: 'Hi {{1}}, order {{2}}.' }] }), 'order_tracking', 'en')).toEqual([
      expect.stringContaining('has 2 variables'),
      expect.stringContaining('has 0 website buttons'),
    ]);
  });
});
