import 'server-only';
import { itemsSubtotal } from '@/lib/bill';
import { formatCurrency } from '@/lib/currency';
import { toMoney } from '@/lib/money';
import { gramsOrNull } from '@/lib/weight';
import { check, db } from './data';
import { titleDetails } from './item-title';
import type { ProductRow, SizeRow } from './serializers';

// What cart lines cost and whether they can be bought, from the catalog: the one source the cart
// page, checkout and order placement use, so no price, quantity or stock sent by a browser is
// trusted. Stock counts pieces; a pack takes pack_size of them. Lines of the same size (or of the
// same product, without sizes) share its stock, whatever their color or unit.

export interface QuoteItemInput {
  productId: number | null;
  sizeId: number | null;
  /** 'bulk' (added after the port): pieces at the bulk price, from the bulk minimum up. */
  purchase: 'single' | 'pack' | 'bulk';
  quantity: number | null;
  color: string | null;
  /** The unit price the customer saw, when known: a different catalog price is reported. */
  price: number | null;
}

export interface QuotedLine {
  productId: number | null;
  sizeId: number | null;
  sizeName: string | null;
  /** "Pencil (Small, Pack of 10, Blue)": the name the order records. */
  title: string;
  name: string;
  image: string | null;
  purchase: 'single' | 'pack' | 'bulk';
  /** Pieces per pack; null for single pieces and bulk (a unit is one piece). */
  packSize: number | null;
  /** The fewest units the line may have: the bulk minimum for bulk, else 1. */
  minQuantity: number;
  color: string | null;
  quantity: number;
  /** Per unit (a piece or a whole pack), with the discount, and before it. */
  unitPrice: number;
  originalPrice: number;
  /** The size's SKU, when the line is a size that has one. */
  sku: string | null;
  pieces: number;
  /** Units (pieces or packs) this line can have, next to the others; null when stock isn't tracked. */
  available: number | null;
  /** Messages for the customer; a line with any can't be ordered. */
  problems: string[];
  priceChanged: boolean;
  /**
   * One unit's weight in grams from the catalog (added for delivery by weight): a piece's for single
   * pieces and bulk, a pack's own (else its pieces') for a pack; null when the product has none. Kept on
   * the server: the cart quote's JSON leaves it out.
   */
  weightGrams: number | null;
}

/** A price to the paisa (the catalog's numeric(10,2) as a number). */
const money = (value: unknown) => toMoney(value as number | string | null);
const quoted = (text: string) => `“${text}”`;

export async function quoteItems(items: QuoteItemInput[]): Promise<{ lines: QuotedLine[]; subtotal: number; ok: boolean }> {
  const productIds = [...new Set(items.map((item) => item.productId).filter((id): id is number => id !== null))];
  const sizeIds = [...new Set(items.map((item) => item.sizeId).filter((id): id is number => id !== null))];
  const products = new Map<number, ProductRow>();
  const sizes = new Map<number, SizeRow>();
  if (productIds.length > 0) {
    for (const row of check(await db().from('products_api').select('*').in('id', productIds)) as ProductRow[]) products.set(row.id, row);
  }
  if (sizeIds.length > 0) {
    for (const row of check(await db().from('product_sizes_api').select('*').in('id', sizeIds)) as SizeRow[]) sizes.set(row.id, row);
  }

  const lines = items.map((item): QuotedLine => {
    const product = item.productId === null ? undefined : products.get(item.productId);
    const name = product?.name ?? 'This product';
    const size = item.sizeId === null ? undefined : sizes.get(item.sizeId);
    const problems: string[] = [];
    const quantity = item.quantity ?? 0;
    const line: QuotedLine = {
      productId: item.productId,
      sizeId: item.sizeId,
      sizeName: size?.size_name ?? null,
      title: name,
      name,
      image: product ? (product.image_file_url ?? product.image ?? null) : null,
      purchase: item.purchase,
      packSize: null,
      minQuantity: 1,
      color: null,
      quantity,
      unitPrice: 0,
      originalPrice: 0,
      sku: null,
      pieces: 0,
      available: null,
      problems,
      priceChanged: false,
      weightGrams: null,
    };

    if (!product || product.status === 'draft') {
      problems.push(`${quoted(name)} is no longer available. Please remove it from your cart.`);
      return line;
    }
    if (!Number.isInteger(quantity) || quantity < 1) problems.push(`Please choose a quantity of at least 1 for ${quoted(name)}.`);

    // The variant: one of the product's active sizes, or the product itself when it has none.
    let variant: ProductRow | SizeRow = product;
    if (product.sizes_active) {
      if (item.sizeId === null) {
        problems.push(`Please select a size of ${quoted(name)} before adding it to your cart.`);
        return line;
      }
      if (!size || size.product_id !== product.id || size.status !== 'active') {
        problems.push(`This size of ${quoted(name)} is no longer available. Please choose another size.`);
        return line;
      }
      variant = size;
      line.sku = size.sku ?? null;
    } else if (item.sizeId !== null) {
      problems.push(`This size of ${quoted(name)} is no longer available.`);
      return line;
    }

    // A pack or bulk line needs the variant to sell that way: its pack_mode says which (packs before bulk existed).
    const bulkMode = variant.pack_mode === 'bulk';
    const pack = item.purchase === 'pack';
    const bulk = item.purchase === 'bulk';
    if (pack && (!variant.sell_pack || bulkMode)) problems.push(`${quoted(name)} is no longer sold in packs.`);
    if (bulk && (!variant.sell_pack || !bulkMode)) problems.push(`${quoted(name)} is no longer sold in bulk.`);
    if (!pack && !bulk && variant.sell_single === false) problems.push(`${quoted(name)} is no longer sold as single pieces.`);

    const colors = product.colors ?? [];
    if (colors.length > 0) {
      // No color chosen: the customer must pick one when there are several; a lone color is the
      // product's color. One that isn't configured is refused.
      if (!item.color) {
        if (colors.length === 1) line.color = colors[0].name;
        else problems.push(`Please select a color of ${quoted(name)} before adding it to your cart.`);
      } else if (!colors.some((color) => color.name === item.color))
        problems.push(`The color ${quoted(item.color)} of ${quoted(name)} is no longer available.`);
      else line.color = item.color;
    }

    line.packSize = pack ? (variant.pack_size ?? null) : null;
    // Bulk: the pack's price is per piece, and its pack size the fewest pieces of a line.
    line.minQuantity = bulk ? Math.max(1, variant.pack_size ?? 1) : 1;
    if (bulk && problems.length === 0 && Number.isInteger(quantity) && quantity >= 1 && quantity < line.minQuantity) {
      problems.push(`Bulk orders of ${quoted(name)} start at ${line.minQuantity} pieces.`);
    }
    line.unitPrice = money(pack || bulk ? (variant.pack_effective_price ?? variant.pack_price) : variant.effective_price);
    line.originalPrice = money(pack || bulk ? variant.pack_price : variant.selling_price);
    line.pieces = quantity * (line.packSize ?? 1);
    const pieceWeight = gramsOrNull(variant.weight_grams);
    line.weightGrams = pack
      ? (gramsOrNull(variant.pack_weight_grams) ?? (pieceWeight !== null && line.packSize ? pieceWeight * line.packSize : null))
      : pieceWeight;
    line.title = `${name}${titleDetails({ ...line, bulk })}`;
    if (item.price !== null && problems.length === 0 && money(item.price) !== line.unitPrice) {
      line.priceChanged = true;
      problems.push(`The price of ${quoted(line.title)} has changed to ${formatCurrency(line.unitPrice)}.`);
    }
    return line;
  });

  // Stock, per pool (a size, or a product without sizes), for tracked products.
  const pools = new Map<string, { stock: number; lines: number[] }>();
  lines.forEach((line, index) => {
    const product = line.productId === null ? undefined : products.get(line.productId);
    // Lines that couldn't be resolved take no stock; the others count even with a problem (a new price).
    if (!product || (line.problems.length > 0 && line.pieces === 0)) return;
    if (!product.track_stock_quantity) return;
    const key = line.sizeId !== null ? `size:${line.sizeId}` : `product:${line.productId}`;
    const stock = line.sizeId !== null ? (sizes.get(line.sizeId)?.stock ?? 0) : product.stock;
    const pool = pools.get(key) ?? { stock, lines: [] };
    pool.lines.push(index);
    pools.set(key, pool);
  });
  for (const pool of pools.values()) {
    const total = pool.lines.reduce((sum, index) => sum + lines[index].pieces, 0);
    for (const index of pool.lines) {
      const line = lines[index];
      const perUnit = line.packSize ?? 1;
      const others = total - line.pieces;
      line.available = Math.max(0, Math.floor((pool.stock - others) / perUnit));
      if (total <= pool.stock) continue;
      if (line.purchase === 'pack' && pool.stock - others < perUnit) {
        line.problems.push(`This pack of ${quoted(line.title)} is unavailable because there are not enough pieces in stock.`);
      } else if (line.available === 0) {
        line.problems.push(`${quoted(line.title)} is currently out of stock.`);
      } else if (line.quantity > line.available) {
        const unit = line.purchase === 'pack' ? (line.available === 1 ? 'pack' : 'packs') : line.available === 1 ? 'piece' : 'pieces';
        line.problems.push(`Only ${line.available} ${unit} of ${quoted(line.title)} ${line.available === 1 ? 'is' : 'are'} available.`);
      }
    }
  }

  // To the paisa, in integers (lib/bill.ts): only the bill's final total is ever rounded to whole rupees.
  const subtotal = toMoney(itemsSubtotal(lines));
  return { lines, subtotal, ok: lines.every((line) => line.problems.length === 0) };
}
