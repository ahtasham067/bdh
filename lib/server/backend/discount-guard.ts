import 'server-only';
import { renderJson } from './http';

// Added with sub-users: discounts are their own section (lib/admin-permissions.ts `discount.update`).
// Someone who may edit products but not discounts can still save a product; the save is refused only
// when it would actually change a discount. A percentage keeps its discounted price in step with the
// price, so a price edit under an unchanged percentage is not a discount change.

export interface DiscountFields {
  discounted_price?: string | number | null;
  discount_percent?: string | number | null;
  pack_discounted_price?: string | number | null;
  pack_discount_percent?: string | number | null;
}

/** An amount or a percentage, none (null, empty, 0) counting as 0. */
const valueOf = (value: string | number | null | undefined): number => {
  if (value === null || value === undefined || value === '') return 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

function sideChanged(
  beforePrice: DiscountFields['discounted_price'],
  beforePercent: DiscountFields['discount_percent'],
  afterPrice: DiscountFields['discounted_price'],
  afterPercent: DiscountFields['discount_percent'],
): boolean {
  if (valueOf(beforePercent) !== valueOf(afterPercent)) return true;
  // The same percentage: its discounted price follows the price, whatever the price does.
  if (valueOf(afterPercent) > 0) return false;
  return valueOf(beforePrice) !== valueOf(afterPrice);
}

/** Whether going from `before` (null: something new) to `after` changes a single-piece or pack discount. */
export function discountChanged(before: DiscountFields | null, after: DiscountFields): boolean {
  const was = before ?? {};
  return (
    sideChanged(was.discounted_price, was.discount_percent, after.discounted_price, after.discount_percent) ||
    sideChanged(was.pack_discounted_price, was.pack_discount_percent, after.pack_discounted_price, after.pack_discount_percent)
  );
}

/** Whether a product form's sizes change a discount: a new size with one, or a stored size's changed. */
export function sizeDiscountsChanged(stored: ReadonlyMap<number, DiscountFields>, sizes: readonly (DiscountFields & { id: number | null })[]): boolean {
  return sizes.some((size) => discountChanged(size.id === null ? null : (stored.get(size.id) ?? null), size));
}

export const DISCOUNT_REFUSED = "You can't change discounts. Please ask the owner to give you the Discounts section.";

/** The answer to a save that changes a discount without the right to. */
export const discountRefused = () => renderJson({ message: DISCOUNT_REFUSED, errors: [DISCOUNT_REFUSED] }, 403);
