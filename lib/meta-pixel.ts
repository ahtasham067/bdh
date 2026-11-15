// The Meta (Facebook / Instagram) Pixel's shared rules, for the browser (lib/client/meta-pixel.ts) and
// the server's Conversions API copy of each Purchase (lib/server/meta-capi.ts): the Pixel ID, the
// Purchase's id and parameters, and the pages that never send anything. Both sides send an order's
// Purchase with the same id and values, so Meta sees it twice and counts it once.

/** A Pixel ID as configured, or empty when it isn't one (digits only, so a template's placeholder can't switch it on). */
export function pixelIdFrom(value: string | undefined): string {
  const id = value?.trim() ?? '';
  return /^\d{5,20}$/.test(id) ? id : '';
}

/**
 * The Pixel ID (NEXT_PUBLIC_META_PIXEL_ID, built into the pages). Empty when unset: then nothing is
 * sent, as in local development, tests and CI builds.
 */
export const META_PIXEL_ID = pixelIdFrom(process.env.NEXT_PUBLIC_META_PIXEL_ID);

/** The shop's prices are in Pakistani rupees. */
export const PIXEL_CURRENCY = 'PKR';

/** A line of an event's `contents`: a product id (as Meta's catalog wants, a string) and how many. */
export interface PixelContent {
  id: string;
  quantity: number;
  item_price?: number;
}

/** An order, as much as Purchase needs: its total (delivery included) and its items. */
export interface PixelOrder {
  id: string | number;
  total: unknown;
  items?: { id: number | null; price?: unknown; quantity?: unknown }[] | null;
}

/** A price or total from the API (a number, or a decimal string like "150.0") as a number. */
export function pixelMoney(value: unknown): number {
  const amount = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(amount) ? amount : 0;
}

/** Admin pages send nothing: staff aren't customers, and their WhatsApp shares aren't enquiries. */
export function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

/**
 * Whether the address's fragment holds a secret: a guest's order link (/order-confirmation/<id>#t=<token>).
 * Meta records the full page address with every event, so nothing is sent from such a page.
 */
export function hasPrivateFragment(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/, '')).has('t');
}

/**
 * Whether the address's query holds a payment's references: PayFast's return to /payment/... carries the
 * basket, its transaction and a validation hash. The result page removes them at once; until then
 * nothing is sent to Meta, which records each event's page address.
 */
export function hasPrivateQuery(search: string | undefined): boolean {
  const query = new URLSearchParams((search ?? '').replace(/^\?/, ''));
  return ['basket_id', 'validation_hash', 'transaction_id', 'BASKET_ID', 'VALIDATION_HASH', 'TRANSACTION_ID'].some((name) => query.has(name));
}

/** How a link reaches the shop, for Meta's Contact event: WhatsApp, a phone call, or neither (null). */
export function contactMethod(href: string | null | undefined): 'whatsapp' | 'phone' | null {
  if (!href) return null;
  const link = href.trim().toLowerCase();
  if (link.startsWith('tel:')) return 'phone';
  if (/^(https?:\/\/)?(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\//.test(link) || link.startsWith('whatsapp:')) return 'whatsapp';
  return null;
}

/** The Purchase's event id, the same in the browser and on the server, so Meta keeps one of the two. */
export function purchaseEventId(orderId: string | number): string {
  return `order-${orderId}`;
}

/** The ids of `contents`, each once. */
export function contentIds(contents: PixelContent[]): string[] {
  return [...new Set(contents.map((content) => content.id))];
}

/** Purchase's parameters: the order's total (delivery included), its products and how many units. */
export function purchaseParams(order: PixelOrder) {
  const contents: PixelContent[] = (order.items ?? [])
    .filter((item) => typeof item.id === 'number')
    .map((item) => ({ id: String(item.id), quantity: Math.max(0, Math.trunc(pixelMoney(item.quantity))), item_price: pixelMoney(item.price) }));
  return {
    value: pixelMoney(order.total),
    currency: PIXEL_CURRENCY,
    content_type: 'product',
    content_ids: contentIds(contents),
    contents,
    num_items: contents.reduce((sum, content) => sum + content.quantity, 0),
  };
}
