import { ACTIONS, allowedActions, canDo, PERMISSION_ACTIONS, PERMISSIONS, RULES } from '../admin-permissions';

// The original roles keep the Rails policy table exactly (the golden master checks it); the three
// actions added with sub-users follow what each role could already do.
const RAILS_TABLE: Record<string, string[]> = {
  super_admin: ACTIONS.filter((action) => action !== 'discount.update' && action !== 'delivery.update' && action !== 'staff.manage'),
  admin: [
    'product.create',
    'product.update',
    'product.destroy',
    'category.create',
    'category.update',
    'category.destroy',
    'brand.create',
    'brand.update',
    'brand.destroy',
    'order.index',
    'order.show',
    'order.create',
    'order.update',
    'revenue.index',
    'product.import',
    'product.export',
    'category.import',
    'category.export',
    'settings.update',
  ],
  stock_manager: ['product.create', 'product.update', 'product.import', 'product.export'],
};

describe('the original roles', () => {
  test.each(Object.entries(RAILS_TABLE))('%s keeps its rights', (role, expected) => {
    const added = ['discount.update', 'delivery.update', 'staff.manage'];
    expect(allowedActions(role).filter((action) => !added.includes(action))).toEqual(expected);
  });

  test('the added actions: discounts for anyone who edits products, delivery for admins, the team for the super admin', () => {
    expect(RULES['discount.update']).toEqual(['super_admin', 'admin', 'stock_manager']);
    expect(RULES['delivery.update']).toEqual(['super_admin', 'admin']);
    expect(RULES['staff.manage']).toEqual(['super_admin']);
  });

  test('sections stored on an original role change nothing', () => {
    expect(allowedActions('stock_manager', ['orders', 'settings'])).toEqual(allowedActions('stock_manager'));
  });

  test('an unknown role may do nothing', () => {
    expect(allowedActions('owner')).toEqual([]);
    expect(canDo(null, 'product.update')).toBe(false);
  });
});

describe('staff accounts', () => {
  test.each(PERMISSIONS.map((permission) => [permission]))('the %s section gives exactly its actions', (permission) => {
    expect(allowedActions('staff', [permission])).toEqual(ACTIONS.filter((action) => PERMISSION_ACTIONS[permission].includes(action)));
  });

  test('no section gives the team or the deleted items', () => {
    const everything = allowedActions('staff', [...PERMISSIONS]);
    for (const action of ['staff.manage', 'archive.index', 'product.restore', 'product.purge', 'category.restore'] as const) {
      expect(everything).not.toContain(action);
    }
  });

  test('sections add up; unknown ones are ignored; none means nothing', () => {
    expect(allowedActions('staff', ['orders', 'manual_orders'])).toEqual(['order.index', 'order.show', 'order.create', 'order.update', 'revenue.index']);
    expect(allowedActions('staff', ['orders', 'everything'])).toEqual(allowedActions('staff', ['orders']));
    expect(allowedActions('staff', null)).toEqual([]);
    expect(canDo({ role: 'staff', permissions: ['delivery'] }, 'delivery.update')).toBe(true);
    expect(canDo({ role: 'staff', permissions: ['delivery'] }, 'settings.update')).toBe(false);
  });
});
