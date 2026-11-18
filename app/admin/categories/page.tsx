'use client';

import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { Download, Edit2, Plus, Trash2, Upload } from 'lucide-react';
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
import { downloadWorkbook, ImportResultView, sendImportFile, type ImportResult } from '@/components/admin/workbook';
import { AdminMessage, AdminShell, AdminTitle, allows, useAdminIdentity } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { useCategories, type StoreCategory } from '@/hooks/use-categories';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { isPlaceholderImage } from '@/lib/images';

const EXPORT = { action: 'export the categories' };
const IMPORT = { action: 'import the file' };

export default function AdminCategoriesPage() {
  const { categories, status, error: loadError, retry } = useCategories();
  const admin = useAdminIdentity();
  // The Excel workbook changes categories: for admins (a stock manager can't edit them).
  const canEdit = allows(admin, 'category.update');
  const [removed, setRemoved] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [workbookError, setWorkbookError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const handleExport = async () => {
    setWorkbookError('');
    setExported('');
    setExporting(true);
    try {
      const { name } = await downloadWorkbook('/api/admin/categories/export', 'categories.xlsx', EXPORT);
      setExported(name);
    } catch (failure) {
      setWorkbookError(thrownErrorMessage(failure, EXPORT));
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async (event: FormEvent) => {
    event.preventDefault();
    setWorkbookError('');
    setExported('');
    setResult(null);
    if (!file) {
      setWorkbookError('Please choose the category file to import (.xlsx or .csv).');
      return;
    }
    setImporting(true);
    try {
      const outcome = await sendImportFile('/api/admin/categories/import', file, IMPORT);
      setResult(outcome);
      if (outcome.ok) {
        setFile(null);
        if (fileInput.current) fileInput.current.value = '';
        // The list shows the added and renamed categories.
        if (outcome.created + outcome.updated > 0) retry();
      }
    } catch (failure) {
      setWorkbookError(thrownErrorMessage(failure, IMPORT));
    } finally {
      setImporting(false);
    }
  };

  const term = search.trim().toLowerCase();
  const visible = categories
    .filter((category) => !removed.includes(category.id))
    .filter((category) => !term || category.name.toLowerCase().includes(term) || (category.description ?? '').toLowerCase().includes(term));

  const remove = async (category: StoreCategory) => {
    const action = { action: 'delete this category' };
    setError('');
    setBusyId(category.id);
    try {
      const response = await authFetch('admin', `/api/categories/${category.id}`, { method: 'DELETE' });
      // A category that still has products answers "First delete products against this category."
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, action));
      setRemoved((current) => [...current, category.id]);
    } catch (failure) {
      setError(thrownErrorMessage(failure, action));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell requires={['product.update', 'category.update']}>
      <AdminTitle
        title="Categories"
        lead="The shop's categories. A category can be deleted once no product uses it; the super admin can restore it from Deleted items."
        actions={
          <>
            {canEdit && (
              <>
                <button type="button" onClick={handleExport} disabled={exporting} className={inkButton({ tone: 'outline', size: 'md' })}>
                  <Download size={18} aria-hidden="true" />
                  {exporting ? 'Preparing file...' : 'Export to Excel'}
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen((open) => !open)}
                  aria-expanded={importOpen}
                  aria-controls="category-import"
                  className={inkButton({ tone: 'outline', size: 'md' })}
                >
                  <Upload size={18} aria-hidden="true" />
                  Import from Excel
                </button>
              </>
            )}
            <Link href="/admin/categories/new" className={inkButton({ tone: 'solid', size: 'md' })}>
              <Plus size={18} aria-hidden="true" />
              Add category
            </Link>
          </>
        }
      />

      {workbookError && <Notice tone="error">{workbookError}</Notice>}
      {exported && (
        <Notice tone="success" title="The file is ready">
          {exported} is downloaded. Change names or descriptions, or add rows, then import it with Import from Excel.
        </Notice>
      )}

      {canEdit && importOpen && (
        <section
          id="category-import"
          aria-labelledby="category-import-title"
          className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6"
        >
          <div className="flex flex-col gap-1">
            <h2 id="category-import-title" className="font-display text-[18px] font-semibold">
              Import categories
            </h2>
            <p className="text-[15px] text-ink-soft">
              Rows with a Category ID update that category; rows without one update the category of the same name, or add a new one. Nothing is deleted, and
              products stay in their categories. If any row has a problem nothing changes, and every problem is listed by row.
            </p>
          </div>
          <form onSubmit={handleImport} noValidate className="flex flex-col gap-5">
            <Field
              label="Category file"
              htmlFor="category-import-file"
              hint="The exported .xlsx file after your changes (a .csv file with the same columns works too)."
            >
              <input
                ref={fileInput}
                id="category-import-file"
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setResult(null);
                  setWorkbookError('');
                }}
                className="block w-full rounded-[8px] border-[1.5px] border-line-strong bg-surface text-[15px] text-ink file:mr-3 file:h-11 file:cursor-pointer file:border-0 file:border-r file:border-line file:bg-paper-hover file:px-4 file:font-bold file:text-ink"
              />
            </Field>
            <div>
              <button type="submit" disabled={importing} className={inkButton({ tone: 'solid', size: 'lg' })}>
                <Upload size={19} aria-hidden="true" />
                {importing ? 'Importing...' : 'Import file'}
              </button>
            </div>
          </form>
          {result && <ImportResultView result={result} />}
        </section>
      )}

      <Field label="Search by name or description" htmlFor="category-search" className="max-w-[440px]">
        <Input id="category-search" type="search" placeholder="Search categories..." value={search} onChange={(event) => setSearch(event.target.value)} />
      </Field>

      {(error || loadError) && (
        <Notice tone="error">
          {error || loadError}
          {loadError && (
            <>
              {' '}
              <button type="button" onClick={retry} className={inkLink}>
                Try again
              </button>
            </>
          )}
        </Notice>
      )}

      {status === 'loading' ? (
        <AdminMessage>Loading categories...</AdminMessage>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.length === 0 ? (
            <p className="py-10 text-center text-ink-muted">{term ? 'No categories match your search.' : 'No categories yet.'}</p>
          ) : (
            visible.map((category) => (
              <div
                key={`${category.id}-${category.name}`}
                className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-surface p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {!isPlaceholderImage(category.image) && (
                    <img src={category.image} alt="" className="size-12 shrink-0 rounded-[8px] border border-line bg-tint-stone object-cover" />
                  )}
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <h2 className="font-display text-[17px] font-bold">{category.name}</h2>
                    {category.description && <p className="text-[15px] text-ink-soft">{category.description}</p>}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Link href={`/admin/categories/${category.id}/edit`} className={inkButton({ tone: 'outline', size: 'card', className: 'px-3' })}>
                    <Edit2 size={16} aria-hidden="true" />
                    Edit
                  </Link>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        type="button"
                        disabled={busyId === category.id}
                        aria-label={`Delete ${category.name}`}
                        className={inkButton({ tone: 'control', size: 'card', className: 'w-11 px-0 text-sale' })}
                      >
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogTitle>Delete category</AlertDialogTitle>
                      <AlertDialogDescription>
                        Delete {category.name}? It leaves the shop; the super admin can restore it from Deleted items.
                      </AlertDialogDescription>
                      <div className="flex justify-end gap-3">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => remove(category)} className="bg-sale hover:bg-sale-hover">
                          Delete
                        </AlertDialogAction>
                      </div>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            ))
          )}
          {visible.length > 0 && (
            <p className="text-[15px] text-ink-muted">
              Showing {visible.length} of {categories.length - removed.length} categories
            </p>
          )}
        </div>
      )}
    </AdminShell>
  );
}
