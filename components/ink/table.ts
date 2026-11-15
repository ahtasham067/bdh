// Data tables (DESIGN.md §7 "Tables"): 1px line rows on white, a 14/700 ink-muted header row,
// 15px cells. Use inside a Card or a `rounded-card border border-line bg-surface` box.

export const inkTable = {
  /** Scroll wrapper, so wide tables scroll inside their card instead of the page (relative: screen-reader-only text, absolutely placed, stays inside it too). */
  wrap: 'relative overflow-x-auto',
  table: 'w-full border-collapse text-left text-[15px] text-ink',
  headRow: 'border-b border-line',
  th: 'whitespace-nowrap px-3 py-3 text-[14px] font-bold text-ink-muted',
  row: 'border-b border-line last:border-b-0 transition-colors hover:bg-paper-hover',
  td: 'px-3 py-3 align-middle',
  /** A full-width message row (loading, nothing found). */
  empty: 'px-3 py-10 text-center text-ink-muted',
  footRow: 'border-t-2 border-line-strong',
} as const;

/** A paper panel for filters and other controls above a list. */
export const inkPanel = 'flex flex-col gap-4 rounded-card border border-line bg-paper p-4 sm:p-5';
