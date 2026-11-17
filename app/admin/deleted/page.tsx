'use client';

import { useEffect, useRef, useState } from 'react';
import { ArchiveRestore, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { AdminShell, AdminTitle, useAdminAllowed } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { cn } from '@/lib/utils';

type Kind = 'products' | 'categories';

interface ArchivedItem {
  id: number;
  name: string;
  /** Products: the category's name, and whether it is deleted too. */
  category?: string | null;
  categoryDeleted?: boolean;
  description?: string | null;
  deletedAt: string;
  deletedBy: string | null;
}

interface Pagination {
  currentPage: number;
  totalPages: number;
  totalCount: number;
}

/** What happened to one product of a selection (POST /api/admin/archive/products/bulk). */
interface BulkResult {
  id: number;
  name: string | null;
  ok: boolean;
  message: string;
}

const LABEL: Record<Kind, { tab: string; one: string }> = {
  products: { tab: 'Products', one: 'product' },
  categories: { tab: 'Categories', one: 'category' },
};

const when = (iso: string) => new Date(iso).toLocaleString('en-PK', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const quoted = (name: string) => `“${name}”`;

/** "“Pen”, “Pad” and “Ruler”", or "… and 3 more" past five names. */
function someNames(items: ArchivedItem[], shown = 5): string {
  const names = items.slice(0, shown).map((item) => quoted(item.name));
  const rest = items.length - names.length;
  if (rest > 0) return `${names.join(', ')} and ${rest} more`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
}

const checkboxLabel = 'flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-bold';
const checkbox = 'size-5 shrink-0 accent-brand';
const dangerButton = inkButton({ tone: 'control', size: 'md', className: 'text-sale' });
const imageFailure = (name: string) =>
  `${quoted(name)} was not deleted: its image couldn't be removed from image storage. Nothing was changed. Please try again.`;

/**
 * Deleted items (super admin only; the API refuses everyone else): products and categories that
 * admins deleted are archived, not removed, and can be restored here. Products can also be deleted
 * permanently, with their sizes and images, one at a time or a selection at once.
 */
export default function DeletedItemsPage() {
  // The super admin only: nobody else's browser asks for the archive.
  const allowed = useAdminAllowed('archive.index');
  const [kind, setKind] = useState<Kind>('products');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ArchivedItem[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ currentPage: 1, totalPages: 1, totalCount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [reload, setReload] = useState(0);
  // Products only: the selection on this page, and what a selection action couldn't do.
  const [selected, setSelected] = useState<number[]>([]);
  const [failures, setFailures] = useState<{ title: string; lines: string[] } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const selectAll = useRef<HTMLInputElement>(null);
  const busy = bulkBusy || busyId !== null;

  useEffect(() => {
    if (!allowed) return;
    const action = { action: `load the deleted ${LABEL[kind].tab.toLowerCase()}` };
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const query = new URLSearchParams({ page: String(page) });
        if (search.trim()) query.set('search', search.trim());
        const response = await authFetch('admin', `/api/admin/archive/${kind}?${query}`, { signal: controller.signal });
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, action));
        const data = await response.json();
        setItems(data[kind] ?? []);
        setPagination(data.pagination);
      } catch (failure) {
        if (!controller.signal.aborted) setError(thrownErrorMessage(failure, action));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [kind, search, page, reload, allowed]);

  // The selection only ever holds products listed on this page.
  const chosen = items.filter((item) => selected.includes(item.id));
  const allChosen = items.length > 0 && chosen.length === items.length;

  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = chosen.length > 0 && !allChosen;
  }, [chosen.length, allChosen]);

  const clearMessages = () => {
    setError('');
    setDone('');
    setFailures(null);
  };

  /** One item: restore it, or (products) delete it permanently. */
  const act = async (item: ArchivedItem, what: 'restore' | 'delete') => {
    const action =
      what === 'restore'
        ? { action: `restore this ${LABEL[kind].one}` }
        : { action: 'permanently delete this product', byStatus: { 502: imageFailure(item.name) } };
    setBusyId(item.id);
    clearMessages();
    try {
      const response =
        what === 'restore'
          ? await authFetch('admin', `/api/admin/archive/${kind}/${item.id}/restore`, { method: 'POST' })
          : await authFetch('admin', `/api/admin/archive/products/${item.id}`, { method: 'DELETE' });
      const data = await response
        .clone()
        .json()
        .catch(() => null);
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, action));
      setDone(typeof data?.message === 'string' ? data.message : what === 'restore' ? 'Restored.' : 'Deleted permanently.');
      setSelected((current) => current.filter((id) => id !== item.id));
      setReload((count) => count + 1);
    } catch (failure) {
      setError(thrownErrorMessage(failure, action));
    } finally {
      setBusyId(null);
    }
  };

  /** The selected products, restored or permanently deleted, each reported; failed ones stay selected. */
  const actOnSelection = async (what: 'restore' | 'delete') => {
    const action = { action: what === 'restore' ? 'restore the selected products' : 'permanently delete the selected products' };
    const names = new Map(chosen.map((item) => [item.id, item.name]));
    setBulkBusy(true);
    clearMessages();
    try {
      const response = await authFetch('admin', '/api/admin/archive/products/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: what, ids: chosen.map((item) => item.id) }),
      });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, action));
      const data = (await response.json()) as { message: string; succeeded: number; failed: number; results: BulkResult[] };
      const failed = data.results.filter((result) => !result.ok);
      if (data.succeeded > 0) setDone(data.message);
      if (failed.length > 0) {
        setFailures({
          title: data.succeeded > 0 ? `${failed.length} could not be ${what === 'restore' ? 'restored' : 'deleted'}:` : data.message,
          lines: failed.map((result) =>
            result.name === null ? `${quoted(names.get(result.id) ?? `Product ${result.id}`)}: ${result.message}` : result.message,
          ),
        });
      }
      setSelected(failed.map((result) => result.id));
      setReload((count) => count + 1);
    } catch (failure) {
      setError(thrownErrorMessage(failure, action));
    } finally {
      setBulkBusy(false);
    }
  };

  const switchTo = (next: Kind) => {
    setKind(next);
    setPage(1);
    setSelected([]);
    clearMessages();
  };

  const goTo = (next: number) => {
    setPage(next);
    setSelected([]);
  };

  return (
    <AdminShell requires="archive.index">
      <AdminTitle
        title="Deleted items"
        lead="Products and categories admins deleted. They are kept, out of the shop and the admin's lists, and can be restored here. Products can also be deleted permanently."
      />

      <div className="flex flex-col gap-4">
        <div role="group" aria-label="Show" className="flex gap-2">
          {(Object.keys(LABEL) as Kind[]).map((entry) => (
            <button
              key={entry}
              type="button"
              aria-pressed={kind === entry}
              onClick={() => switchTo(entry)}
              className={inkButton({ tone: 'control', size: 'pill' })}
            >
              {LABEL[entry].tab}
            </button>
          ))}
        </div>
        <Field label={`Search deleted ${LABEL[kind].tab.toLowerCase()} by name`} htmlFor="deleted-search" className="max-w-[440px]">
          <Input
            id="deleted-search"
            type="search"
            placeholder="Search..."
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              goTo(1);
            }}
          />
        </Field>
      </div>

      {done && <Notice tone="success">{done}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {failures && (
        <Notice tone="error" title={failures.title}>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {failures.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Notice>
      )}

      {kind === 'products' && items.length > 0 && (
        <div
          role="group"
          aria-label="Selected products"
          className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        >
          <label className={checkboxLabel}>
            <input
              ref={selectAll}
              type="checkbox"
              checked={allChosen}
              disabled={busy}
              onChange={(event) => setSelected(event.target.checked ? items.map((item) => item.id) : [])}
              className={checkbox}
            />
            Select all on this page
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[15px] text-ink-soft">{chosen.length} selected</span>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button type="button" disabled={chosen.length === 0 || busy} className={inkButton({ tone: 'outline', size: 'md' })}>
                  <ArchiveRestore size={18} aria-hidden="true" />
                  Restore selected
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogTitle>Restore {chosen.length === 1 ? 'product' : `${chosen.length} products`}</AlertDialogTitle>
                <AlertDialogDescription>
                  {`${someNames(chosen)} ${chosen.length === 1 ? 'goes' : 'go'} back into the shop and the admin's product list, with sizes, prices, stock and images.`}
                </AlertDialogDescription>
                <div className="flex justify-end gap-3">
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => actOnSelection('restore')}>Restore</AlertDialogAction>
                </div>
              </AlertDialogContent>
            </AlertDialog>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button type="button" disabled={chosen.length === 0 || busy} className={dangerButton}>
                  <Trash2 size={18} aria-hidden="true" />
                  Delete permanently
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogTitle>Delete {chosen.length === 1 ? 'product' : `${chosen.length} products`} permanently</AlertDialogTitle>
                <AlertDialogDescription>
                  {`${someNames(chosen)} ${chosen.length === 1 ? 'is' : 'are'} removed for good, with ${chosen.length === 1 ? 'its' : 'their'} sizes and images. This can't be undone. Past orders keep their items.`}
                </AlertDialogDescription>
                <div className="flex justify-end gap-3">
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => actOnSelection('delete')} className="bg-sale hover:bg-sale-hover">
                    Delete permanently
                  </AlertDialogAction>
                </div>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      )}

      <section aria-label={`Deleted ${LABEL[kind].tab.toLowerCase()}`} aria-busy={loading} className="flex flex-col gap-3">
        {!loading && items.length === 0 && !error && (
          <p className="rounded-card border border-line bg-surface px-5 py-10 text-center text-[16px] text-ink-muted">
            {search.trim() ? `No deleted ${LABEL[kind].tab.toLowerCase()} match “${search.trim()}”.` : `No deleted ${LABEL[kind].tab.toLowerCase()}.`}
          </p>
        )}
        <ul className={cn('flex flex-col gap-3', loading && 'opacity-60')}>
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
            >
              <div className="flex min-w-0 items-start gap-3">
                {kind === 'products' && (
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.name}`}
                    checked={selected.includes(item.id)}
                    disabled={busy}
                    onChange={(event) => setSelected((current) => (event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id)))}
                    className={cn(checkbox, 'mt-0.5')}
                  />
                )}
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="break-words font-display text-[17px] font-bold">{item.name}</h2>
                  {kind === 'products' && (
                    <p className="text-[14px] text-ink-muted">
                      {item.category ?? 'No category'}
                      {item.categoryDeleted && ' (deleted too: restore it first)'}
                    </p>
                  )}
                  <p className="text-[14px] text-ink-soft">
                    Deleted {when(item.deletedAt)}
                    {item.deletedBy && ` by ${item.deletedBy}`}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button type="button" disabled={busy} aria-label={`Restore ${item.name}`} className={inkButton({ tone: 'outline', size: 'md' })}>
                      <ArchiveRestore size={18} aria-hidden="true" />
                      Restore
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogTitle>Restore {LABEL[kind].one}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {kind === 'products'
                        ? `“${item.name}” goes back into the shop and the admin's product list, with its sizes, prices, stock and image.`
                        : `“${item.name}” goes back into the shop's categories.`}
                    </AlertDialogDescription>
                    <div className="flex justify-end gap-3">
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => act(item, 'restore')}>Restore</AlertDialogAction>
                    </div>
                  </AlertDialogContent>
                </AlertDialog>
                {kind === 'products' && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button type="button" disabled={busy} aria-label={`Delete ${item.name} permanently`} className={dangerButton}>
                        <Trash2 size={18} aria-hidden="true" />
                        Delete permanently
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogTitle>Delete product permanently</AlertDialogTitle>
                      <AlertDialogDescription>
                        {`“${item.name}” is removed for good, with its sizes and image. This can't be undone. Past orders keep their items.`}
                      </AlertDialogDescription>
                      <div className="flex justify-end gap-3">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => act(item, 'delete')} className="bg-sale hover:bg-sale-hover">
                          Delete permanently
                        </AlertDialogAction>
                      </div>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </li>
          ))}
        </ul>

        {pagination.totalPages > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3">
            <button type="button" disabled={page <= 1 || loading} onClick={() => goTo(page - 1)} className={inkButton({ tone: 'control', size: 'md' })}>
              Previous
            </button>
            <span className="text-[15px] text-ink-soft">
              Page {pagination.currentPage} of {pagination.totalPages} · {pagination.totalCount} deleted
            </span>
            <button
              type="button"
              disabled={page >= pagination.totalPages || loading}
              onClick={() => goTo(page + 1)}
              className={inkButton({ tone: 'control', size: 'md' })}
            >
              Next
            </button>
          </nav>
        )}
        {loading && items.length === 0 && <p className="py-6 text-center text-ink-muted">Loading...</p>}
        {error && (
          <button type="button" onClick={() => setReload((count) => count + 1)} className={cn(inkLink, 'self-start text-[15px]')}>
            Try again
          </button>
        )}
      </section>
    </AdminShell>
  );
}
