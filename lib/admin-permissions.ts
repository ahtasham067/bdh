// Who may do what in the admin: the rules the API enforces (lib/server/backend/auth.ts `authorize`)
// and the admin pages follow (components/ink/admin.tsx). Shared by the server and the browser, so it
// imports nothing.
//
// The three original roles keep the Rails policy table exactly (the golden master checks it):
// `super_admin` can do everything, `admin` everything but the deleted items and the team, and
// `stock_manager` the products without deleting them. A `staff` account (a sub-user) gets only the
// sections the super admin ticked for it, in `admin_users.permissions`.

/** The sections a sub-user can be given. */
export const PERMISSIONS = ['products', 'orders', 'manual_orders', 'discounts', 'delivery', 'catalog', 'settings'] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABELS: Record<Permission, { label: string; description: string }> = {
  products: { label: 'Products', description: 'Add, edit and delete products; Excel import and export.' },
  orders: { label: 'Orders', description: 'See orders and revenue, change their status, send WhatsApp confirmations.' },
  manual_orders: { label: 'Manual orders', description: 'Take phone orders on the New manual order page.' },
  discounts: { label: 'Discounts', description: 'Change product discounts and give extra discounts on manual orders.' },
  delivery: { label: 'Delivery', description: 'Delivery charges, delivery times and days off.' },
  catalog: { label: 'Categories and brands', description: 'Add, edit and delete categories and brands; the category workbook.' },
  settings: { label: 'Store settings', description: 'Minimum order and opening hours.' },
};

export const ADMIN_ROLES = ['super_admin', 'admin', 'stock_manager', 'staff'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super admin',
  admin: 'Admin',
  stock_manager: 'Stock manager',
  staff: 'Custom',
};

export const ACTIONS = [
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
  'archive.index',
  'product.restore',
  'product.purge',
  'category.restore',
  // Added with sub-users: discounts and delivery were part of product.update and settings.update.
  'discount.update',
  'delivery.update',
  'staff.manage',
] as const;
export type Action = (typeof ACTIONS)[number];

const ADMIN = ['super_admin', 'admin'] as const;
const STAFF = ['super_admin', 'admin', 'stock_manager'] as const;
const SUPER_ADMIN = ['super_admin'] as const;

/** The original roles' policy table (Pundit's, plus what came after the port). */
export const RULES: Record<Action, readonly string[]> = {
  'product.create': STAFF,
  'product.update': STAFF,
  'product.destroy': ADMIN,
  'category.create': ADMIN,
  'category.update': ADMIN,
  'category.destroy': ADMIN,
  'brand.create': ADMIN,
  'brand.update': ADMIN,
  'brand.destroy': ADMIN,
  'order.index': ADMIN,
  'order.show': ADMIN,
  'order.create': ADMIN,
  'order.update': ADMIN,
  'revenue.index': ADMIN,
  'product.import': STAFF,
  'product.export': STAFF,
  // The category workbook changes categories: for those who may edit them.
  'category.import': ADMIN,
  'category.export': ADMIN,
  'settings.update': ADMIN,
  'archive.index': SUPER_ADMIN,
  'product.restore': SUPER_ADMIN,
  'product.purge': SUPER_ADMIN,
  'category.restore': SUPER_ADMIN,
  // A stock manager could always change a product's discount (it was part of the product form).
  'discount.update': STAFF,
  'delivery.update': ADMIN,
  'staff.manage': SUPER_ADMIN,
};

/** What each section gives a sub-user. Deleted items and the team stay the super admin's alone. */
export const PERMISSION_ACTIONS: Record<Permission, readonly Action[]> = {
  products: ['product.create', 'product.update', 'product.destroy', 'product.import', 'product.export'],
  orders: ['order.index', 'order.show', 'order.update', 'revenue.index'],
  manual_orders: ['order.create'],
  discounts: ['discount.update'],
  delivery: ['delivery.update'],
  catalog: ['category.create', 'category.update', 'category.destroy', 'category.import', 'category.export', 'brand.create', 'brand.update', 'brand.destroy'],
  settings: ['settings.update'],
};

export const isPermission = (value: unknown): value is Permission => typeof value === 'string' && (PERMISSIONS as readonly string[]).includes(value);
export const isAdminRole = (value: unknown): value is AdminRole => typeof value === 'string' && (ADMIN_ROLES as readonly string[]).includes(value);

/** Everything an account may do, from its role and (for a sub-user) its sections. */
export function allowedActions(role: string, permissions?: readonly string[] | null): Action[] {
  if (role === 'staff') {
    const granted = new Set((permissions ?? []).filter(isPermission).flatMap((permission) => PERMISSION_ACTIONS[permission]));
    return ACTIONS.filter((action) => granted.has(action));
  }
  return ACTIONS.filter((action) => RULES[action].includes(role));
}

export interface AdminAccess {
  role: string;
  permissions?: readonly string[] | null;
}

/** Whether an account may do an action. */
export function canDo(access: AdminAccess | null | undefined, action: Action): boolean {
  return Boolean(access) && allowedActions(access!.role, access!.permissions).includes(action);
}
