// The cart in localStorage under `cart`: one line per product and choice (size, color, single piece
// or pack). Every page reads and writes it through these functions, and writers fire `cartUpdated`
// on window so the header count, the product cards and the cart page follow along. Lines saved by
// earlier versions of the pages (`size_id` / `size_name`, ids like "5-12", names like
// "Marker Set - Small") are read in the current shape.

/** A product with the choices made for it, before a quantity is given. */
export interface CartItem {
  /** The product id (lines saved earlier may hold "product-size"). */
  id: number | string;
  product_id?: number;
  name?: string;
  /** Price of one unit: a piece, a size, or a whole pack (the server prices every order again). */
  price?: number | string;
  /** The unit's price before its discount. */
  originalPrice?: number;
  image?: string;
  sizeId?: number;
  sizeName?: string;
  sizeCode?: string;
  color?: string;
  /** Absent for single pieces; 'bulk' (added after the port): pieces at the bulk price, from a minimum. */
  purchase?: 'pack' | 'bulk';
  /** Pieces in one pack, with `purchase: 'pack'`. */
  packSize?: number;
  /** The fewest pieces a bulk line may have, with `purchase: 'bulk'`. */
  bulkMin?: number;
  [field: string]: unknown;
}

export interface CartLine extends CartItem {
  quantity: number;
}

const STORAGE_KEY = 'cart';

/** Fired on window whenever this tab changes the cart (the `storage` event only reaches other tabs). */
export const CART_UPDATED_EVENT = 'cartUpdated';

function productIdOf(line: CartLine | CartItem): number {
  if (typeof line.product_id === 'number') return line.product_id;
  return typeof line.id === 'number' ? line.id : Number.parseInt(String(line.id), 10);
}

/** A line in the current shape. */
function normalize(line: CartLine): CartLine {
  const { size_id, size_name, size_code, ...rest } = line;
  const sizeId = line.sizeId ?? (typeof size_id === 'number' ? size_id : undefined);
  const sizeName = line.sizeName ?? (typeof size_name === 'string' ? size_name : undefined);
  const sizeCode = line.sizeCode ?? (typeof size_code === 'string' ? size_code : undefined);
  const productId = productIdOf(line);
  let name = line.name;
  if (name && sizeName && name.endsWith(` - ${sizeName}`)) name = name.slice(0, -(sizeName.length + 3));
  return {
    ...rest,
    id: productId,
    product_id: productId,
    ...(name !== undefined && { name }),
    ...(sizeId !== undefined && { sizeId }),
    ...(sizeName !== undefined && { sizeName }),
    ...(sizeCode !== undefined && { sizeCode }),
  };
}

/** The stored cart as text: a cheap, stable snapshot for `useSyncExternalStore`. */
export function cartSnapshot(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function readCart(): CartLine[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? (parsed as CartLine[]).map(normalize) : [];
  } catch {
    return [];
  }
}

function writeCart(lines: CartLine[]): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
  window.dispatchEvent(new Event(CART_UPDATED_EVENT));
}

/** Calls `listener` whenever the cart changes, in this tab or another; returns the unsubscribe. */
export function subscribeCart(listener: () => void): () => void {
  window.addEventListener(CART_UPDATED_EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(CART_UPDATED_EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

/** What makes a line: the product and the choices made for it. */
export function lineKey(line: CartLine | CartItem): string {
  const normal = normalize({ ...line, quantity: 0 });
  return [normal.product_id, normal.sizeId ?? '', normal.color ?? '', normal.purchase ?? 'single'].join('|');
}

/** Whether two lines are the same cart entry (same product, size, color, single piece or pack). */
export function isSameLine(a: CartLine | CartItem, b: CartLine | CartItem): boolean {
  return lineKey(a) === lineKey(b);
}

function isPlainLine(line: CartLine, productId: number): boolean {
  return lineKey(line) === lineKey({ id: productId });
}

/** Quantity of a product bought as single pieces, without size or color (0 when it isn't there). */
export function productQuantity(productId: number): number {
  return readCart().find((line) => isPlainLine(line, productId))?.quantity ?? 0;
}

/** Quantity of the line for `item` (0 when it isn't in the cart). */
export function lineQuantity(item: CartItem): number {
  return readCart().find((line) => isSameLine(line, item))?.quantity ?? 0;
}

/** The number of units in the cart: what the header shows. */
export function cartItemCount(): number {
  return readCart().reduce((sum, line) => sum + (Number.isFinite(line.quantity) && line.quantity > 0 ? line.quantity : 0), 0);
}

/** Sets a line's quantity: adds it from `line` when it is new, and removes it at 0. */
export function setLineQuantity(line: CartItem, quantity: number): void {
  const lines = readCart();
  const index = lines.findIndex((existing) => isSameLine(existing, line));
  if (quantity <= 0) {
    if (index >= 0) lines.splice(index, 1);
  } else if (index >= 0) {
    lines[index] = { ...lines[index], quantity };
  } else {
    lines.push(normalize({ ...line, quantity }));
  }
  writeCart(lines);
}

/** Sets the quantity of a product bought as single pieces, without size or color. */
export function setProductQuantity(line: CartItem & { id: number }, quantity: number): void {
  setLineQuantity(line, quantity);
}

/** Adds `quantity` units: to the matching line when there is one, else as a new line. */
export function addToCart(line: CartItem, quantity: number): void {
  if (!(quantity > 0)) return;
  const existing = readCart().find((current) => isSameLine(current, line));
  setLineQuantity(line, (existing?.quantity ?? 0) + quantity);
}

/** Updates the prices of lines to what the store charges now (the cart page, after a price change). */
export function repriceLines(updates: { line: CartItem; price: number; originalPrice: number }[]): void {
  const lines = readCart();
  let changed = false;
  for (const update of updates) {
    const index = lines.findIndex((existing) => isSameLine(existing, update.line));
    if (index < 0) continue;
    lines[index] = { ...lines[index], price: update.price, originalPrice: update.originalPrice };
    changed = true;
  }
  if (changed) writeCart(lines);
}

export function removeLine(line: CartItem): void {
  setLineQuantity(line, 0);
}

export function clearCart(): void {
  writeCart([]);
}

/**
 * Puts back a cart saved earlier (an online order cancelled before it was paid, lib/client/payments.ts):
 * the lines it held, in the current shape, added to anything put in the cart since.
 */
export function restoreCart(lines: unknown[]): void {
  const restored = lines
    .filter((line): line is CartLine => Boolean(line) && typeof line === 'object' && typeof (line as CartLine).quantity === 'number')
    .map(normalize);
  const current = readCart();
  writeCart([...current, ...restored.filter((line) => !current.some((entry) => isSameLine(entry, line)))]);
}

/** The choices of a line, for display: "Small", "Pack of 10", "Blue". */
export function lineDetails(line: CartLine): string[] {
  const details: string[] = [];
  if (line.sizeName) details.push(line.sizeName);
  if (line.purchase === 'pack' && line.packSize) details.push(`Pack of ${line.packSize}`);
  if (line.purchase === 'bulk') details.push('Bulk');
  if (line.color) details.push(line.color);
  return details;
}

/** "Pencil (Pack of 10, Blue)": the line's name with its choices, as the order records it. */
export function lineTitle(line: CartLine): string {
  const details = lineDetails(line);
  const name = line.name ?? 'Product';
  return details.length > 0 ? `${name} (${details.join(', ')})` : name;
}

/**
 * A line as the order and cart quote APIs take it: the product and the choices made for it. The
 * server prices it from the catalog; `price` (what the customer saw) only tells it whether the price
 * changed meanwhile.
 */
export function orderItem(line: CartLine) {
  return {
    id: productIdOf(line),
    product_id: productIdOf(line),
    name: lineTitle(line),
    price: line.price,
    image: line.image,
    quantity: line.quantity,
    ...(line.sizeId !== undefined && { sizeId: line.sizeId }),
    ...(line.color && { color: line.color }),
    ...(line.purchase === 'pack' && { purchase: 'pack' as const, packSize: line.packSize }),
    ...(line.purchase === 'bulk' && { purchase: 'bulk' as const }),
  };
}
