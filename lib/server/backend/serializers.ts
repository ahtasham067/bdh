import 'server-only';
import { fromPaisa, lineTotal, toMoney, toPaisa } from '@/lib/money';
import { courierLabel } from '@/lib/server/courier/types';
import { rubyDecimalString, rubyRoundedDecimalString } from '@/lib/server/rails-compat/decimal';
import { baseItemName, titleDetails } from './item-title';

export type Decimal = number | string | null;

const decimal = (value: Decimal) => (value === null ? null : rubyDecimalString(value));

// --- Timestamps: stored as UTC in `timestamp without time zone`, returned by the Data API without zone.

function splitTimestamp(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?/.exec(value);
  if (!match) throw new Error(`Unexpected timestamp ${value}`);
  return { date: match[1], time: match[2], fraction: match[3] ?? '' };
}

/** ActiveSupport's JSON time format (millisecond precision): "2026-01-02T13:01:00.000Z". */
export function railsJsonTime(value: string): string {
  const { date, time, fraction } = splitTimestamp(value);
  return `${date}T${time}.${fraction.padEnd(3, '0').slice(0, 3)}Z`;
}

/** `Time#iso8601`: "2026-01-05T10:00:00Z". */
export function railsIso8601(value: string): string {
  const { date, time } = splitTimestamp(value);
  return `${date}T${time}Z`;
}

// --- Products -----------------------------------------------------------------------------------

/** A products_api row: every products column plus the pricing the view computes. */
export interface ProductRow {
  id: number;
  original_id: number | null;
  category_id: number;
  name: string;
  slug: string | null;
  description: string | null;
  image: string | null;
  image_file_url: string | null;
  image_file_public_id: string | null;
  stock: number;
  featured: boolean;
  selling_price: Decimal;
  purchasing_price: Decimal;
  discounted_price: Decimal;
  base_price: Decimal;
  track_stock_quantity: boolean;
  has_sizes: boolean;
  default_size_id: number | null;
  category_name: string | null;
  category_ref: number | null;
  effective_price: Decimal;
  has_discount: boolean;
  discount_percentage: Decimal;
  savings_amount: Decimal;
  sizes_active: boolean;
  min_price: Decimal;
  max_price: Decimal;
  in_stock: boolean;
  /** products_api, for the admin list: pieces in stock (summed over active sizes), and whether any run low. */
  total_stock?: number;
  low_stock?: boolean;
  colors: Array<{ name: string; hex: string }>;
  /** Whether the product page notes that the colors may vary (only meaningful with colors). */
  color_disclaimer: boolean;
  /** Whether the price moves often (the Frequently Changing Rates List); the admin's only. */
  rate_changes_frequently: boolean;
  /** The brand (added after the port; products_api names it). */
  brand_id: number | null;
  brand_name?: string | null;
  brand_slug?: string | null;
  /** Whether the brand is on (products_api, 20261115000009); null without a brand. */
  brand_active?: boolean | null;
  /** Discounts as a percentage off (added after the port); null: none. */
  discount_percent: number | null;
  pack_discount_percent: number | null;
  sell_single: boolean;
  sell_pack: boolean;
  pack_size: number | null;
  pack_price: Decimal;
  pack_discounted_price: Decimal;
  /** products_api: the pack's price with its discount (0 = none), and whether it has one. */
  pack_effective_price: Decimal;
  pack_has_discount: boolean;
  /** 'pack' (a box of pack_size) or 'bulk' (pieces at pack_price each, from pack_size up). */
  pack_mode: string | null;
  status: string;
  /** Grams per piece and per pack (20261125000001); null: unknown (delivery counts the default weight). */
  weight_grams?: number | null;
  pack_weight_grams?: number | null;
  /** products_api: whether a way the product is sold has no weight. */
  weight_missing?: boolean;
}

export interface SizeRow {
  id: number;
  product_id: number;
  size_name: string;
  size_code: string;
  price: Decimal;
  selling_price: Decimal;
  purchasing_price: Decimal;
  discounted_price: Decimal;
  stock: number;
  sku: string | null;
  status: string;
  position: number | null;
  created_at: string;
  updated_at: string;
  effective_price?: Decimal;
  has_discount?: boolean;
  discount_percentage?: Decimal;
  savings_amount?: Decimal;
  sell_single?: boolean;
  sell_pack?: boolean;
  pack_size?: number | null;
  pack_price?: Decimal;
  pack_discounted_price?: Decimal;
  pack_effective_price?: Decimal;
  pack_has_discount?: boolean;
  discount_percent?: Decimal;
  pack_discount_percent?: Decimal;
  pack_mode?: string | null;
  /** Grams per piece and per pack (20261125000001); null: unknown. */
  weight_grams?: number | null;
  pack_weight_grams?: number | null;
}

/**
 * How a product or size is sold, added after the port: only when it differs from "single pieces
 * only", so everything else keeps the Rails shape. packPrice is the price with the pack's own
 * discount; packSellingPrice the one before it.
 */
function sellingJson(row: {
  sell_single?: boolean;
  sell_pack?: boolean;
  pack_size?: number | null;
  pack_price?: Decimal;
  pack_effective_price?: Decimal;
  pack_has_discount?: boolean;
  pack_mode?: string | null;
}) {
  if (!row.sell_pack) return row.sell_single === false ? { sellSingle: false } : {};
  return {
    sellSingle: row.sell_single !== false,
    sellPack: true,
    packSize: row.pack_size ?? null,
    packPrice: decimal(row.pack_effective_price ?? row.pack_price ?? null),
    packSellingPrice: decimal(row.pack_price ?? null),
    packHasDiscount: row.pack_has_discount ?? false,
    // Bulk (added after the port): packSize is the minimum and packPrice the price per piece.
    ...(row.pack_mode === 'bulk' && { packMode: 'bulk' as const }),
  };
}

/** `name.downcase.gsub(' ', '-')`, the image fallback path segment. */
const fallbackSegment = (name: string) => name.toLowerCase().replaceAll(' ', '-');

function priceRange(row: ProductRow): string | null {
  if (!row.sizes_active || row.min_price === null || row.max_price === null) return null;
  const min = `Rs.${rubyRoundedDecimalString(row.min_price, 2)}`;
  return Number(row.min_price) === Number(row.max_price) ? min : `${min} - Rs.${rubyRoundedDecimalString(row.max_price, 2)}`;
}

/**
 * ProductsController#product_json size entries. The cost (`purchasingPrice`) is business data for
 * the admin only (`withCost`); Rails sent it to everyone.
 */
export function productSizeJson(size: SizeRow, defaultSizeId: number | null, withCost = false, tracked = true) {
  return {
    id: size.id,
    sizeName: size.size_name,
    sizeCode: size.size_code,
    price: decimal(size.effective_price ?? null),
    sellingPrice: decimal(size.selling_price),
    discountedPrice: decimal(size.discounted_price),
    hasDiscount: size.has_discount ?? false,
    discountPercentage: size.discount_percentage == null ? 0 : rubyDecimalString(size.discount_percentage),
    savingsAmount: size.savings_amount == null ? 0 : rubyDecimalString(size.savings_amount),
    ...(withCost && { purchasingPrice: decimal(size.purchasing_price) }),
    stock: size.stock,
    sku: size.sku,
    status: size.status,
    position: size.position,
    // Something of the size can be bought: a piece, or a whole pack (anything, when stock isn't tracked).
    inStock: !tracked || (size.sell_single !== false && size.stock > 0) || (size.sell_pack === true && size.stock >= (size.pack_size ?? 1)),
    isDefault: defaultSizeId === size.id,
    ...sellingJson(size),
    ...(withCost && percentJson(size)),
    ...(withCost && weightJson(size)),
  };
}

/** A product's or size's weights in grams (added for delivery by weight), for editors only and only when set. */
function weightJson(row: { weight_grams?: number | null; pack_weight_grams?: number | null }) {
  return {
    ...(row.weight_grams != null && { weightGrams: Number(row.weight_grams) }),
    ...(row.pack_weight_grams != null && { packWeightGrams: Number(row.pack_weight_grams) }),
  };
}

/** The admin's percentages off (the form edits them), only when set (added after the port). */
function percentJson(row: { discount_percent?: Decimal; pack_discount_percent?: Decimal }) {
  return {
    ...(row.discount_percent != null && { discountPercent: Number(row.discount_percent) }),
    ...(row.pack_discount_percent != null && { packDiscountPercent: Number(row.pack_discount_percent) }),
  };
}

/** ProductsController#product_json; the cost of the product and its sizes only `withCost` (admins). */
export function productJson(row: ProductRow, sizes?: SizeRow[], withCost = false) {
  const json: Record<string, unknown> = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    price: decimal(row.effective_price),
    sellingPrice: decimal(row.selling_price),
    discountedPrice: decimal(row.discounted_price),
    hasDiscount: row.has_discount,
    discountPercentage: row.discount_percentage == null ? 0 : rubyDecimalString(row.discount_percentage),
    savingsAmount: row.savings_amount == null ? 0 : rubyDecimalString(row.savings_amount),
    categoryId: row.category_ref,
    category: row.category_name,
    description: row.description,
    image: row.image_file_url ?? row.image ?? `/products/${fallbackSegment(row.name)}.jpg`,
    stock: row.stock,
    featured: row.featured,
    ...(withCost && { purchasingPrice: decimal(row.purchasing_price) }),
    trackStockQuantity: row.track_stock_quantity,
    hasSizes: row.sizes_active,
    priceRange: priceRange(row),
    inStock: row.in_stock,
  };
  if (sizes) json.sizes = sizes.map((size) => productSizeJson(size, row.default_size_id, withCost, row.track_stock_quantity !== false));
  // Options added after the port, only on products that use them: every other product keeps the
  // exact Rails shape (and a product without them is sold as single pieces, in no particular color).
  if (row.colors?.length > 0) {
    json.colors = row.colors;
    json.colorDisclaimer = row.color_disclaimer === true;
  }
  Object.assign(json, sellingJson(row));
  if (withCost) Object.assign(json, percentJson(row), weightJson(row));
  // The brand, only on products that have one (added after the port). A switched-off brand is the
  // admin's only (the product form keeps it); customers see the product without a brand.
  if (row.brand_id && row.brand_name && row.brand_slug) {
    if (row.brand_active !== false) json.brand = { id: row.brand_id, name: row.brand_name, slug: row.brand_slug };
    else if (withCost) json.brand = { id: row.brand_id, name: row.brand_name, slug: row.brand_slug, active: false };
  }
  // The admin's marker for prices that move often: never sent to customers, and only when it is on.
  if (withCost && row.rate_changes_frequently === true) json.rateChangesFrequently = true;
  // Only admins see drafts, and a product without `status` is published.
  if (row.status === 'draft') json.status = 'draft';
  return json;
}

/** `render json: product_size`: the raw Active Record attributes. */
export function sizeRecordJson(size: SizeRow) {
  return {
    id: size.id,
    product_id: size.product_id,
    size_name: size.size_name,
    size_code: size.size_code,
    price: decimal(size.price),
    selling_price: decimal(size.selling_price),
    purchasing_price: decimal(size.purchasing_price),
    stock: size.stock,
    sku: size.sku,
    status: size.status,
    position: size.position,
    created_at: railsJsonTime(size.created_at),
    updated_at: railsJsonTime(size.updated_at),
    discounted_price: decimal(size.discounted_price),
  };
}

// --- Categories -----------------------------------------------------------------------------------

export interface CategoryRow {
  id: number;
  original_id: number | null;
  name: string;
  description: string | null;
  image_url: string | null;
}

/** CategoriesController#category_json (a category without an image gets the fallback path Rails intended). */
export function categoryJson(row: CategoryRow) {
  return {
    id: row.original_id ?? row.id,
    name: row.name,
    description: row.description,
    image: row.image_url ?? `/categories/${fallbackSegment(row.name)}.jpg`,
  };
}

// --- Orders -----------------------------------------------------------------------------------------

export interface OrderRow {
  id: number;
  /** null for a guest's order (added after the port). */
  user_id: number | null;
  status: string;
  payment_method: string;
  delivery_slot: string;
  subtotal: Decimal;
  delivery_charges: Decimal;
  total: Decimal;
  /** total − (subtotal + delivery_charges): only the final total is rounded to whole rupees (20261115000008). */
  rounding_adjustment?: Decimal;
  created_at: string;
  /** The customer's instructions (added after the port); null when none were given. */
  instructions: string | null;
  /** An online payment's status (added after the port; null for cash on delivery). */
  payment_status?: string | null;
  /** The shop still sets the delivery charge (outside the delivery area; 20261117000002). */
  delivery_charge_pending?: boolean | null;
  /** Delivery or pickup (20261125000003); null on orders placed before. */
  delivery_type?: string | null;
  /** Courier bookings (20261117000004): the booked one is shown to the customer. */
  shipments?: {
    id?: number;
    provider: string;
    status: string;
    tracking_number: string | null;
    courier_status: string | null;
    tracking_events: unknown;
    courier_status_at?: string | null;
    last_synced_at?: string | null;
    error?: string | null;
    retry_at?: string | null;
  }[];
  users: { phone_number: string | null } | null;
  order_items: Array<{ id: number; product_id: number | null; name: string; price: Decimal; image: string | null; quantity: number }>;
  /** A pickup order's address has no street address (20261125000003). */
  shipping_addresses: Array<{
    id: number;
    name: string;
    email: string | null;
    phone: string;
    address: string | null;
    city: string | null;
    zip_code: string | null;
  }>;
}

export const ORDER_SELECT =
  'id, user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, rounding_adjustment, created_at, instructions, payment_status, ' +
  'delivery_charge_pending, delivery_type, shipments(id, provider, status, tracking_number, courier_status, tracking_events, courier_status_at, last_synced_at, error, retry_at), users(phone_number), order_items(id, product_id, name, price, image, quantity), ' +
  'shipping_addresses(id, name, email, phone, address, city, zip_code)';

/** The booked shipment of an order, for its customer: `{ shipment }`, or nothing. */
function courierJson(shipments: OrderRow['shipments']) {
  const booked = (shipments ?? []).find((shipment) => shipment.status === 'booked' && shipment.tracking_number);
  if (!booked) return {};
  const events = Array.isArray(booked.tracking_events) ? (booked.tracking_events as { status?: unknown; at?: unknown }[]) : [];
  const updated = booked.courier_status_at ?? booked.last_synced_at ?? null;
  return {
    shipment: {
      courier: courierLabel(booked.provider),
      trackingNumber: booked.tracking_number,
      status: booked.courier_status,
      events: events
        .filter((event) => typeof event.status === 'string')
        .map((event) => ({ status: String(event.status), at: typeof event.at === 'string' ? event.at : null })),
      // Added with order tracking: when the courier last said where it is.
      ...(updated && { updatedAt: new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(updated) ? updated : `${updated}Z`).toISOString() }),
    },
  };
}

/**
 * For the admin's order list (added with order tracking): an order whose latest courier booking failed
 * and isn't booked, with the reason and whether it waits for staff (no automatic retry). Nothing else.
 */
export function adminCourierJson(row: OrderRow) {
  const shipments = [...(row.shipments ?? [])].sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
  if (shipments.some((shipment) => shipment.status === 'booked' || shipment.status === 'booking')) return {};
  const latest = shipments[0];
  if (latest?.status !== 'failed') return {};
  return { courierBooking: { status: 'failed', error: latest.error ?? null, needsAttention: !latest.retry_at } };
}

/** OrdersController#order_json. */
export function orderJson(row: OrderRow) {
  const items = [...row.order_items].sort((a, b) => a.id - b.id);
  const address = [...row.shipping_addresses].sort((a, b) => a.id - b.id)[0];
  return {
    id: String(row.id),
    userId: row.user_id,
    userPhoneNumber: row.users?.phone_number ?? null,
    items: items.map((item) => ({
      id: item.product_id,
      name: item.name,
      price: item.price === null ? null : Number(item.price),
      image: item.image,
      quantity: item.quantity,
    })),
    shippingAddress: address
      ? {
          name: address.name,
          email: address.email,
          phone: address.phone,
          address: address.address,
          city: address.city,
          zipCode: address.zip_code,
        }
      : null,
    paymentMethod: row.payment_method,
    deliverySlot: row.delivery_slot,
    subtotal: decimal(row.subtotal),
    deliveryCharges: decimal(row.delivery_charges),
    total: row.total === null ? null : Number(row.total),
    createdAt: railsIso8601(row.created_at),
    status: row.status,
    // Added after the port, and only on a guest's order: every other order keeps the Rails shape.
    ...(row.user_id === null ? { guest: true } : {}),
    // Added after the port, and only when the customer gave some (the order's owner and admins see it).
    ...(row.instructions ? { instructions: row.instructions } : {}),
    // Added after the port, and only when the total was rounded (an order with paisa in its items or
    // delivery): what was added to (or taken off) the exact total to make it whole rupees.
    ...(toPaisa(row.rounding_adjustment ?? 0) !== 0 ? { roundingAdjustment: toMoney(row.rounding_adjustment ?? 0) } : {}),
    // Added after the port, and only on an order paid online: awaiting payment, paid, failed, cancelled
    // or expired. Cash on delivery orders keep the Rails shape.
    ...(row.payment_status ? { paymentStatus: row.payment_status } : {}),
    // Added with delivery by distance, and only while the shop still sets the delivery charge (the
    // order's delivery charges and total leave it out until then).
    ...(row.delivery_charge_pending ? { deliveryChargePending: true } : {}),
    // Added with courier delivery, and only on orders placed since: 'delivery' or 'pickup' (from the
    // shop's Outlet 1). Customers never see which courier service carries the parcel.
    ...(row.delivery_type ? { deliveryType: row.delivery_type } : {}),
    // Added with courier booking, and only once the order is booked: the courier, the consignment
    // number and where the parcel is.
    ...courierJson(row.shipments),
  };
}

// --- Admin order details (added after the port) ------------------------------------------------------

export interface OrderDetailRow {
  id: number;
  user_id: number | null;
  status: string;
  payment_method: string;
  delivery_slot: string;
  subtotal: Decimal;
  delivery_charges: Decimal;
  total: Decimal;
  /** total − (subtotal + delivery_charges): only the final total is rounded to whole rupees (20261115000008). */
  rounding_adjustment?: Decimal;
  created_at: string;
  updated_at: string;
  delivery_latitude: Decimal;
  delivery_longitude: Decimal;
  delivery_distance_km: Decimal;
  /** Normal or urgent delivery, the city zone and the place picked (added after the port; null on older orders). */
  delivery_option?: string | null;
  delivery_zone?: string | null;
  delivery_place?: string | null;
  /** Outside the delivery area (20261117000002): the shop sets the charge; who did and when; how the km were measured. */
  delivery_charge_pending?: boolean | null;
  delivery_charge_set_at?: string | null;
  delivery_distance_source?: string | null;
  /**
   * Delivery or pickup and what the charge came from (20261125000003): the courier service chosen, the
   * parcel's weight, the quote's snapshot, the calculated amount, whether staff set the charge, and who.
   */
  delivery_type?: string | null;
  delivery_service?: string | null;
  delivery_weight_grams?: number | null;
  delivery_quote?: DeliverySnapshotJson | null;
  delivery_charge_calculated?: Decimal;
  delivery_charge_source?: string | null;
  charge_setter?: { name: string | null; username: string } | null;
  /** The WhatsApp confirmation (added after the port; null when none was sent). */
  whatsapp_status?: string | null;
  whatsapp_confirmed_at?: string | null;
  /** What happened to the confirmation (20261116000003): the reason it failed, the tries, Meta's delivery report. */
  whatsapp_error?: string | null;
  whatsapp_attempts?: number | null;
  whatsapp_last_attempt_at?: string | null;
  whatsapp_delivery?: string | null;
  instructions: string | null;
  /** An online payment (added after the port): its status, when it was paid; null for cash on delivery. */
  payment_status?: string | null;
  paid_at?: string | null;
  /** `disabled_at`: when the customer closed the account (milestone M0c); its email is then a placeholder. */
  users: {
    name: string | null;
    email: string | null;
    phone_number: string | null;
    address: string | null;
    created_at: string;
    disabled_at?: string | null;
  } | null;
  order_items: Array<{
    id: number;
    product_id: number | null;
    product_size_id: number | null;
    name: string;
    price: Decimal;
    image: string | null;
    quantity: number;
    pack_size: number | null;
    size_name: string | null;
    color: string | null;
    original_price: Decimal;
    sku: string | null;
    /** A manual order's extra discount on the line (added after the port; null on the rest). */
    extra_discount_type?: string | null;
    extra_discount_value?: Decimal;
    extra_discount_amount?: Decimal;
  }>;
  shipping_addresses: OrderRow['shipping_addresses'];
}

export const ORDER_DETAIL_SELECT =
  'id, user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, rounding_adjustment, created_at, updated_at, ' +
  'delivery_latitude, delivery_longitude, delivery_distance_km, delivery_option, delivery_zone, delivery_place, whatsapp_status, whatsapp_confirmed_at, ' +
  'delivery_charge_pending, delivery_charge_set_at, delivery_distance_source, ' +
  'delivery_type, delivery_service, delivery_weight_grams, delivery_quote, delivery_charge_calculated, delivery_charge_source, ' +
  'charge_setter:admin_users!orders_delivery_charge_set_by_fkey(name, username), ' +
  'whatsapp_error, whatsapp_attempts, whatsapp_last_attempt_at, whatsapp_delivery, instructions, payment_status, paid_at, ' +
  'users(name, email, phone_number, address, created_at, disabled_at), ' +
  'order_items(id, product_id, product_size_id, name, price, image, quantity, pack_size, size_name, color, original_price, sku, ' +
  'extra_discount_type, extra_discount_value, extra_discount_amount), ' +
  'shipping_addresses(id, name, email, phone, address, city, zip_code)';

/** orders.delivery_quote as stored (lib/server/backend/delivery.ts DeliverySnapshot). */
export type DeliverySnapshotJson = Record<string, unknown>;

/** The catalog's current state of an ordered product (order items have no foreign key to products). */
export interface OrderedProductRow {
  id: number;
  slug: string | null;
  image: string | null;
  image_file_url: string | null;
  deleted_at: string | null;
}

const amount = (value: Decimal) => (value === null ? null : Number(value));

/**
 * An order as it was placed, for the admin's order page: names, choices and prices come from the
 * order's own rows, so later product edits don't change it. The catalog only supplies a picture when
 * the item recorded none, and whether the product still exists.
 */
/** An order's WhatsApp confirmation for the admin; null when none was tried. */
export function whatsappJson(
  row: Pick<
    OrderDetailRow,
    'whatsapp_status' | 'whatsapp_confirmed_at' | 'whatsapp_error' | 'whatsapp_attempts' | 'whatsapp_last_attempt_at' | 'whatsapp_delivery'
  >,
) {
  if (!row.whatsapp_status && !row.whatsapp_attempts) return null;
  return {
    status: row.whatsapp_status ?? null,
    confirmedAt: row.whatsapp_confirmed_at ? railsIso8601(row.whatsapp_confirmed_at) : null,
    error: row.whatsapp_error ?? null,
    attempts: row.whatsapp_attempts ?? 0,
    lastAttemptAt: row.whatsapp_last_attempt_at ? railsIso8601(row.whatsapp_last_attempt_at) : null,
    delivery: row.whatsapp_delivery ?? null,
  };
}

export function adminOrderDetailJson(row: OrderDetailRow, products: Map<number, OrderedProductRow>) {
  const address = [...row.shipping_addresses].sort((a, b) => a.id - b.id)[0];
  const items = [...row.order_items]
    .sort((a, b) => a.id - b.id)
    .map((item) => {
      const product = item.product_id === null ? undefined : products.get(item.product_id);
      const unitPrice = amount(item.price) ?? 0;
      const originalPrice = amount(item.original_price);
      const plain = { sizeName: item.size_name, packSize: item.pack_size, color: item.color };
      // Bulk pieces have no pack size; the name says "Bulk" (lib/server/backend/item-title.ts).
      const bulk = !item.pack_size && item.name.endsWith(titleDetails({ ...plain, bulk: true }));
      const choices = { ...plain, bulk };
      return {
        id: item.id,
        productId: item.product_id,
        name: item.name,
        baseName: baseItemName(item.name, choices),
        sizeName: item.size_name,
        color: item.color,
        purchase: item.pack_size ? ('pack' as const) : bulk ? ('bulk' as const) : ('single' as const),
        packSize: item.pack_size,
        quantity: item.quantity,
        pieces: item.quantity * (item.pack_size ?? 1),
        unitPrice,
        originalPrice,
        lineTotal: lineTotal(unitPrice, item.quantity),
        sku: item.sku,
        image: item.image || product?.image_file_url || product?.image || null,
        product: { exists: Boolean(product), archived: Boolean(product?.deleted_at), slug: product?.slug ?? null },
        // Staff's extra discount on a manual order's line: how it was given and the rupees it took off each unit.
        ...(item.extra_discount_type && {
          extraDiscount: {
            type: item.extra_discount_type,
            value: amount(item.extra_discount_value ?? null),
            amount: amount(item.extra_discount_amount ?? null),
          },
        }),
      };
    });
  const recorded = items.filter((item) => item.originalPrice !== null);
  const discount =
    recorded.length > 0
      ? fromPaisa(recorded.reduce((sum, item) => sum + Math.max(0, toPaisa(item.originalPrice!) - toPaisa(item.unitPrice)) * item.quantity, 0))
      : null;

  return {
    id: row.id,
    status: row.status,
    paymentMethod: row.payment_method,
    deliverySlot: row.delivery_slot,
    createdAt: railsIso8601(row.created_at),
    updatedAt: railsIso8601(row.updated_at),
    subtotal: amount(row.subtotal),
    discount,
    deliveryCharges: amount(row.delivery_charges),
    roundingAdjustment: toMoney(row.rounding_adjustment ?? 0),
    total: amount(row.total),
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    pieceCount: items.reduce((sum, item) => sum + item.pieces, 0),
    customer: row.users
      ? {
          id: row.user_id,
          name: row.users.name,
          email: row.users.email,
          phone: row.users.phone_number,
          address: row.users.address,
          customerSince: railsIso8601(row.users.created_at),
          // Closed by the customer (milestone M0c): when. Its email is a placeholder and its phone gone;
          // the order keeps the details given with it.
          ...(row.users.disabled_at && { closedAt: railsIso8601(row.users.disabled_at) }),
        }
      : null,
    shippingAddress: address
      ? { name: address.name, email: address.email, phone: address.phone, address: address.address, city: address.city, zipCode: address.zip_code }
      : null,
    // Placed without an account: the shipping address holds the guest's details.
    guest: row.user_id === null,
    // The customer's instructions for the order, as plain text; null when none were given.
    instructions: row.instructions ?? null,
    // The pin delivery was priced by, its distance from the shop and how it was measured (by road, or a
    // straight line when the road distance couldn't be worked out or the pin is outside the area).
    deliveryLocation:
      row.delivery_latitude !== null && row.delivery_longitude !== null
        ? {
            latitude: Number(row.delivery_latitude),
            longitude: Number(row.delivery_longitude),
            distanceKm: amount(row.delivery_distance_km),
            distanceSource: row.delivery_distance_source ?? null,
          }
        : null,
    // Outside the delivery area: the shop sets the charge (this order's page), and when it did.
    deliveryChargePending: row.delivery_charge_pending === true,
    deliveryChargeSetAt: row.delivery_charge_set_at ? railsIso8601(row.delivery_charge_set_at) : null,
    // Normal or urgent delivery, within or outside the city, and the place searched for (null when not chosen).
    deliveryOption: row.delivery_option ?? null,
    deliveryZone: row.delivery_zone ?? null,
    deliveryPlace: row.delivery_place ?? null,
    // Delivery or pickup (null: placed before couriers, a delivery), the courier service the charge came
    // from (the cheapest for the weight and city), the parcel's weight, the quote kept with the order
    // (every service's base, fuel, GST and total, the rate card used), the charge as calculated, and
    // whether staff set the charge themselves ('manual'), who and when (deliveryChargeSetAt).
    deliveryType: row.delivery_type ?? null,
    deliveryService: row.delivery_service ?? null,
    deliveryWeightGrams: row.delivery_weight_grams ?? null,
    deliveryQuote: row.delivery_quote ?? null,
    deliveryChargeCalculated: row.delivery_charge_calculated == null ? null : amount(row.delivery_charge_calculated),
    deliveryChargeSource: row.delivery_charge_source ?? null,
    deliveryChargeSetBy: row.charge_setter ? { name: row.charge_setter.name ?? row.charge_setter.username } : null,
    // The customer's WhatsApp confirmation: sent, failed, confirmed or (older orders, the two-button
    // template's Cancel) declined, with why it failed, how many tries and Meta's delivery report; null
    // when none was tried.
    whatsapp: whatsappJson(row),
    // An online payment: its status and when it was paid (the attempts are added by the controller);
    // null for cash on delivery and phone orders.
    payment: row.payment_status ? { status: row.payment_status, paidAt: row.paid_at ? railsIso8601(row.paid_at) : null } : null,
    items,
  };
}
