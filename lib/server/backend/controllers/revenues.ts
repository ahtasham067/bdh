import 'server-only';
import { authorize, requireAdmin } from '../auth';
import { check, db } from '../data';
import { HttpException, present, renderJson, stringParam } from '../http';
import type { ActionContext } from '../router';

/** Ruby's Date.parse for the formats the admin UI sends; anything else raises (500), as in Rails. */
export function parseDate(value: unknown): string {
  const text = stringParam(value as never)?.trim() ?? '';
  const match = /^(\d{4})[-/]?(\d{2})[-/]?(\d{2})$/.exec(text);
  const date = match && new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (!match || !date || date.getUTCMonth() !== Number(match[2]) - 1 || date.getUTCDate() !== Number(match[3])) {
    throw new HttpException(500, `invalid date: ${text}`);
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

// RevenuesController#index: total amount per month of revenue_date.
export async function revenuesIndex(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'revenue.index');
  const start = present(ctx.params.startDate) ? parseDate(ctx.params.startDate) : null;
  const end = present(ctx.params.endDate) ? parseDate(ctx.params.endDate) : null;
  const rows = check(await db().rpc('revenue_by_month', { p_start: start, p_end: end })) as Array<{
    month: string;
    total_revenue: number | string;
  }>;
  return renderJson(rows.map((row) => ({ month: row.month, totalRevenue: Number(row.total_revenue) })));
}
