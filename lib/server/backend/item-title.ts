// The choices an order item's name carries: "Pencil (Small, Pack of 10, Blue)". Pricing builds the
// name with it when an order is placed; the admin's order details take it off again to show the
// product's own name next to the choices.

export interface ItemChoices {
  sizeName: string | null;
  packSize: number | null;
  color: string | null;
  /** Bulk pieces (added after the port): "Bulk" in the name. */
  bulk?: boolean;
}

/** " (Small, Pack of 10, Blue)", " (Bulk)", or "" when nothing was chosen. */
export function titleDetails({ sizeName, packSize, color, bulk }: ItemChoices): string {
  const details = [sizeName, packSize ? `Pack of ${packSize}` : bulk ? 'Bulk' : null, color].filter(Boolean);
  return details.length > 0 ? ` (${details.join(', ')})` : '';
}

/** The stored name without the choices, when it ends exactly with them (older items don't). */
export function baseItemName(name: string, choices: ItemChoices): string {
  const suffix = titleDetails(choices);
  return suffix && name.endsWith(suffix) && name.length > suffix.length ? name.slice(0, -suffix.length) : name;
}
