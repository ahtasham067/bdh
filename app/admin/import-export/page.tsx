'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import { CategoryMultiSelect } from '@/components/admin/category-picker';
import { downloadWorkbook, ImportResultView, sendImportFile, type ImportResult } from '@/components/admin/workbook';
import { AdminShell, AdminTitle } from '@/components/ink/admin';
import { inkButton } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { useCategories } from '@/hooks/use-categories';
import { thrownErrorMessage } from '@/lib/client/errors';

const EXPORT = { action: 'export the products' };
const RATES_LIST = { action: 'download the Frequently Changing Rates List' };
const IMPORT = { action: 'import the file' };

interface Exported {
  name: string;
  missingPictures: number;
}

/** The export's address: every product, or those of the chosen categories (by name). */
function exportPath(categories: string[]): string {
  const query = categories.map((name) => `categories[]=${encodeURIComponent(name)}`).join('&');
  return `/api/admin/products/export${query ? `?${query}` : ''}`;
}

/** "products_….xlsx is downloaded", and how many pictures it lacks, if any. */
function ReadyNotice({ exported, detail }: { exported: Exported; detail?: string }) {
  const missing = exported.missingPictures;
  return (
    <Notice tone={missing > 0 ? 'info' : 'success'} title="The file is ready">
      {exported.name} is downloaded{detail ? ` (${detail})` : ''}.
      {missing > 0 &&
        ` ${missing} picture${missing === 1 ? '' : 's'} couldn't be added to it; ${missing === 1 ? 'its link is' : 'their links are'} in the Image URL column.`}
    </Notice>
  );
}

export default function AdminImportExportPage() {
  const { categories } = useCategories();
  const [chosen, setChosen] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exported, setExported] = useState<(Exported & { categories: number }) | null>(null);
  const [listing, setListing] = useState(false);
  const [listError, setListError] = useState('');
  const [listed, setListed] = useState<Exported | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const handleExport = async () => {
    setExportError('');
    setExported(null);
    setExporting(true);
    try {
      const { name, response } = await downloadWorkbook(exportPath(chosen), 'products.xlsx', EXPORT);
      setExported({ name, missingPictures: Number(response.headers.get('x-missing-pictures')) || 0, categories: chosen.length });
    } catch (failure) {
      setExportError(thrownErrorMessage(failure, EXPORT));
    } finally {
      setExporting(false);
    }
  };

  const handleRatesList = async () => {
    setListError('');
    setListed(null);
    setListing(true);
    try {
      const { name, response } = await downloadWorkbook('/api/admin/products/export?list=frequent-rates', 'frequently-changing-rates.xlsx', RATES_LIST);
      setListed({ name, missingPictures: Number(response.headers.get('x-missing-pictures')) || 0 });
    } catch (failure) {
      setListError(thrownErrorMessage(failure, RATES_LIST));
    } finally {
      setListing(false);
    }
  };

  const handleImport = async (event: FormEvent) => {
    event.preventDefault();
    setImportError('');
    setResult(null);
    if (!file) {
      setImportError('Please choose the product file to import (.xlsx or .csv).');
      return;
    }
    setImporting(true);
    try {
      const outcome = await sendImportFile('/api/admin/products/import', file, IMPORT);
      setResult(outcome);
      if (outcome.ok) {
        setFile(null);
        if (fileInput.current) fileInput.current.value = '';
      }
    } catch (failure) {
      setImportError(thrownErrorMessage(failure, IMPORT));
    } finally {
      setImporting(false);
    }
  };

  return (
    <AdminShell requires="product.export">
      <AdminTitle
        title="Import / Export"
        lead="Update many products at once in Excel: export them, change stock, prices, packs, discounts or pictures, then import the same file."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-[18px] font-semibold">1. Export</h2>
            <p className="text-[15px] text-ink-soft">An Excel file (.xlsx) with one row per product, or one row per size of a product with sizes.</p>
          </div>
          <Field label="Categories to export" htmlFor="export-categories" hint="Choose one or more categories, or leave it empty to export every category.">
            <CategoryMultiSelect
              id="export-categories"
              categories={categories}
              value={chosen}
              onChange={(names) => {
                setChosen(names);
                setExported(null);
                setExportError('');
              }}
            />
          </Field>
          {exportError && <Notice tone="error">{exportError}</Notice>}
          {exported && (
            <ReadyNotice
              exported={exported}
              detail={exported.categories > 0 ? `${exported.categories} categor${exported.categories === 1 ? 'y' : 'ies'}` : 'every category'}
            />
          )}
          <div>
            <button type="button" onClick={handleExport} disabled={exporting} className={inkButton({ tone: 'solid', size: 'lg' })}>
              <Download size={19} aria-hidden="true" />
              {exporting ? 'Preparing file...' : 'Download Excel file'}
            </button>
          </div>

          <div className="flex flex-col gap-3 border-t border-line pt-5">
            <div className="flex flex-col gap-1">
              <h3 className="font-display text-[16px] font-semibold">Frequently Changing Rates List</h3>
              <p className="text-[15px] text-ink-soft">
                Only the products marked &ldquo;Rate changes frequently&rdquo;, from every category: a separate file to update their prices quickly.
              </p>
            </div>
            {listError && <Notice tone="error">{listError}</Notice>}
            {listed && <ReadyNotice exported={listed} />}
            <div>
              <button
                type="button"
                onClick={handleRatesList}
                disabled={listing}
                className={inkButton({ tone: 'outline', size: 'lg', className: 'whitespace-normal text-center' })}
              >
                <Download size={19} aria-hidden="true" />
                {listing ? 'Preparing file...' : 'Download Frequently Changing Rates List'}
              </button>
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-[18px] font-semibold">2. Import</h2>
            <p className="text-[15px] text-ink-soft">
              Every row is checked first. If any row has a problem nothing changes, and every problem is listed by row.
            </p>
          </div>
          <form onSubmit={handleImport} noValidate className="flex flex-col gap-5">
            <Field label="Product file" htmlFor="import-file" hint="The exported .xlsx file after your changes (a .csv file with the same columns works too).">
              <input
                ref={fileInput}
                id="import-file"
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setResult(null);
                  setImportError('');
                }}
                className="block w-full rounded-[8px] border-[1.5px] border-line-strong bg-surface text-[15px] text-ink file:mr-3 file:h-11 file:cursor-pointer file:border-0 file:border-r file:border-line file:bg-paper-hover file:px-4 file:font-bold file:text-ink"
              />
            </Field>
            {importError && <Notice tone="error">{importError}</Notice>}
            <div>
              <button type="submit" disabled={importing} className={inkButton({ tone: 'solid', size: 'lg' })}>
                <Upload size={19} aria-hidden="true" />
                {importing ? 'Importing...' : 'Import file'}
              </button>
            </div>
          </form>
        </section>
      </div>

      {result && <ImportResultView result={result} />}

      <section className="flex flex-col gap-3 rounded-card border border-line bg-paper p-5 sm:p-6">
        <h2 className="font-display text-[17px] font-semibold">How to edit the file</h2>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-[15px] leading-[1.55] text-ink-soft">
          <li>Keep the Product ID and Size ID columns as they are: they tell the import which product and size each row updates, so nothing is added twice.</li>
          <li>
            A row without a Product ID updates the product with the same name (capital letters and extra spaces don&apos;t matter), or adds a new product when
            no product has that name. If two products share the name, put the Product ID of the one to update in the row.
          </li>
          <li>
            On a row that updates a product, an empty cell keeps its current value. Only an empty discounted price changes something: it means no discount.
          </li>
          <li>Stock is in pieces. A pack uses &ldquo;Pieces Per Pack&rdquo; of them. Stock may be left empty when Track Stock is No.</li>
          <li>Cost Per Piece can have up to 2 decimal places, like 4.66.</li>
          <li>
            Rate Changes Frequently (Yes / No) puts a product in the Frequently Changing Rates List. Leave it empty to keep the product&apos;s current setting.
            It never changes a price by itself.
          </li>
          <li>
            Single Piece and Pack say how a product or size is sold (Yes / No), each with its own price and discounted price. Leave a discounted price empty (or
            0) for no discount.
          </li>
          <li>To add a size, add a row with the product&apos;s ID and a new Size Name, and leave Size ID empty.</li>
          <li>Colors are written as a name and a hex code, separated by semicolons: Red #D32F2F; Blue #1565C0.</li>
          <li>
            The Picture column shows each product&apos;s picture, and Image URL holds its link. To replace a picture, put the link to the new one (a JPG, PNG,
            GIF or WebP picture on the web) in Image URL and set Image Changed to Yes. With Image Changed No, the picture stays as it is.
          </li>
          <li>An empty Image URL never removes a picture: remove one in the product&apos;s form.</li>
          <li>
            In a description, start a line with &ldquo;•&rdquo; or &ldquo;-&rdquo; to show it as a bullet point (Alt+Enter starts a new line inside a cell).
          </li>
        </ul>
      </section>
    </AdminShell>
  );
}
