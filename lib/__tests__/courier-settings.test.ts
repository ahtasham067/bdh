import { DEFAULT_SHIPMENT_TYPES, parseCourierBookingSettings, shipmentTypesFrom } from '../courier-settings';

// Automatic courier booking's settings (lib/courier-settings.ts), checked the same way by the admin page and
// the server (and by the database's courier_shipment_types_valid).

describe('parseCourierBookingSettings', () => {
  test('the switch and the three names, trimmed; blank names allowed', () => {
    expect(parseCourierBookingSettings({ autoBook: true, shipmentTypes: { express: ' overnight ', economy: 'Detain  Express', overland: '' } })).toEqual({
      settings: { autoBook: true, shipmentTypes: { express: 'overnight', economy: 'Detain Express', overland: '' } },
      problems: [],
    });
    expect(parseCourierBookingSettings({ autoBook: false, shipmentTypes: {} }).settings).toEqual({
      autoBook: false,
      shipmentTypes: { express: '', economy: '', overland: '' },
    });
  });

  test('each problem by field', () => {
    const { settings, problems } = parseCourierBookingSettings({ autoBook: 'yes', shipmentTypes: { express: '<b>', economy: 3, overland: 'x'.repeat(51) } });
    expect(settings).toBeNull();
    expect(problems.map((problem) => problem.field)).toEqual(['autoBook', 'shipmentTypes.express', 'shipmentTypes.economy', 'shipmentTypes.overland']);
    expect(problems[1].message).toContain('Express / Overnight');
  });
});

test('stored names read safely; the default names only "overnight", the one Leopards documents', () => {
  expect(DEFAULT_SHIPMENT_TYPES).toEqual({ express: 'overnight', economy: '', overland: '' });
  expect(shipmentTypesFrom({ express: 'overnight', economy: 'detain', overland: '<x>' })).toEqual({ express: 'overnight', economy: 'detain', overland: '' });
  expect(shipmentTypesFrom(null)).toEqual({ express: '', economy: '', overland: '' });
});
