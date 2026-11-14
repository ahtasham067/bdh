import type { Role } from '../lib/types.ts';

// Mirrors the seed data (supabase/seed.sql): the ids and logins the scenarios use.

export const CREDENTIALS: Record<Exclude<Role, 'anon'>, { kind: 'customer' | 'admin'; login: string; password: string }> = {
  ali: { kind: 'customer', login: 'ali@example.com', password: 'password123' },
  sara: { kind: 'customer', login: 'sara@example.com', password: 'password456' },
  mixed: { kind: 'customer', login: 'Mixed.Case@Example.com', password: 'password789' },
  admin: { kind: 'admin', login: 'superadmin', password: 'superadmin123' },
  stockManager: { kind: 'admin', login: 'stockmanager', password: 'stockmanager123' },
  legacyAdmin: { kind: 'admin', login: 'legacyadmin', password: 'legacyadmin123' },
  // Added after the port (no golden recording uses it): the super admin of Deleted items.
  superAdmin: { kind: 'admin', login: 'owner', password: 'owner12345' },
};

export const USER = { ali: 1, sara: 2, mixed: 3, guest: 4 } as const;

export const CATEGORY = {
  stationery: 1, // has image
  general: 2, // no image
  art: 3, // has image, no products
  legacy: 4, // original_id 44
  shadowed: 5, // shadowed by category 6 (original_id 5)
  shadowing: 6,
} as const;

export const PRODUCT = {
  bluePen: 1, // image, featured
  redNotebook: 2, // 90 of 120, legacy image column, stock 5
  geometryBox: 3, // 100 of 150, featured
  glueStick: 4, // discounted_price 0
  markerSet: 5, // sizes S (default) / M / XL (inactive), image
  sketchPad: 6, // sizes A4 / A3 (inactive default) / A5
  eraser: 7, // stock not tracked
  stapler: 8, // out of stock
  urduPen: 9, // name "قلم", empty slug
  cafePencil: 10, // "Café Crème Pencil"
  legacyProduct: 11, // original_id 1001
  shadowedProduct: 12, // shadowed by product 13 (original_id 12)
  shadowingProduct: 13,
  priceMatchPen: 14, // discounted_price == selling_price
  recycledPen: 15, // "Pen 100% Recycled"
} as const;

export const SIZE = { markerS: 1, markerM: 2, markerXL: 3, sketchA4: 4, sketchA3: 5, sketchA5: 6 } as const;
