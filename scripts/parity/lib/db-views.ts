import { readFileSync } from 'node:fs';
import path from 'node:path';
import { FIXTURES_DIR } from '../config.ts';
import type { ViewName } from './types.ts';

/** Seeded image URL → id of the Rails blob it stands in for (the golden master names images by blob). */
export function readImageMap(): Record<string, number> {
  return JSON.parse(readFileSync(path.join(FIXTURES_DIR, 'image-map.json'), 'utf8')) as Record<string, number>;
}

const literal = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** A seeded image is `blob:<id>`, an upload made during the run `new`, no image null. */
function imageRef(column: string): string {
  const seeded = Object.entries(readImageMap()).map(([url, blobId]) => `when ${column} = ${literal(url)} then 'blob:${blobId}'`);
  return `(case when ${column} is null then null ${seeded.join(' ')} else 'new' end) as image_ref`;
}

/**
 * Logical DB views recorded after write scenarios, with the columns the golden master recorded from
 * the Rails schema. Timestamps are left out (they differ by construction). A pending password reset
 * is Supabase Auth's recovery token; Rails kept its own in users.reset_password_token.
 */
export function viewSql(view: ViewName): string {
  switch (view) {
    case 'products':
      return `select p.id, p.original_id, p.category_id, p.name, p.slug, p.description, p.image, p.stock, p.featured,
        p.selling_price::text, p.purchasing_price::text, p.discounted_price::text, p.base_price::text,
        p.track_stock_quantity, p.status, p.has_sizes, p.default_size_id, ${imageRef('p.image_file_url')}
        from products p order by p.id`;
    case 'product_sizes':
      return `select id, product_id, size_name, size_code, price::text, selling_price::text, purchasing_price::text,
        discounted_price::text, stock, sku, status, position from product_sizes order by id`;
    case 'categories':
      return `select c.id, c.original_id, c.name, c.description, ${imageRef('c.image_url')} from categories c order by c.id`;
    case 'users':
      return `select u.id, u.original_id, u.email, u.name, u.phone_number, u.phone_verified, u.address,
        coalesce((select a.recovery_token <> '' from auth.users a where a.id = u.auth_user_id), false) as has_reset_token
        from users u order by u.id`;
    case 'admin_users':
      return 'select id, original_id, username, email, role from admin_users order by id';
    case 'orders':
      return `select id, user_id, status, payment_method, delivery_slot, subtotal::text, delivery_charges::text, total::text
        from orders order by id`;
    case 'order_items':
      return `select id, order_id, product_id, name, price::text, image, quantity, product_size_id, size_name
        from order_items order by id`;
    case 'shipping_addresses':
      return 'select id, order_id, name, email, phone, address, city, zip_code from shipping_addresses order by id';
    case 'revenues':
      return 'select id, order_id, product_id, quantity, amount::text, revenue_date::text from revenues order by id';
  }
}
