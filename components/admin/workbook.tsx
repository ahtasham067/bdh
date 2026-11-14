'use client';

import { Notice } from '@/components/ink/notice';
import { inkTable } from '@/components/ink/table';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, UserFacingError } from '@/lib/client/errors';
import { cn } from '@/lib/utils';

// The Excel workbooks of the admin (products on the Import / Export page, categories on the
// Categories page): downloading an export, sending a file to import, and showing what the import did.

export interface ImportResult {
  /** Whether the file was imported (a refused file may have no row errors, e.g. an old .xls). */
  ok: boolean;
  message: string;
  created: number;
  updated: number;
  unchanged: number;
  errors: { row: number | null; message: string }[];
}

/** The file name the server gave the download, e.g. products_2026-09-28.xlsx. */
function fileName(disposition: string | null, fallback: string): string {
  const match = /filename="?([^";]+)"?/i.exec(disposition ?? '');
  return match?.[1] ?? fallback;
}

/** Downloads an export (throws a message for the admin when it fails); returns the response for its headers. */
export async function downloadWorkbook(path: string, fallback: string, action: { action: string }): Promise<{ name: string; response: Response }> {
  const response = await authFetch('admin', path);
  if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, action));
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const name = fileName(response.headers.get('content-disposition'), fallback);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return { name, response };
}

/** Sends a file to an import endpoint: what the import did, or why the file was refused (row by row). */
export async function sendImportFile(path: string, file: File, action: { action: string }): Promise<ImportResult> {
  const body = new FormData();
  body.append('file', file);
  const response = await authFetch('admin', path, { method: 'POST', body });
  const data = await response
    .clone()
    .json()
    .catch(() => null);
  if (data && typeof data.message === 'string' && Array.isArray(data.errors)) return { ...data, ok: response.ok };
  throw new UserFacingError(await responseErrorMessage(response, action));
}

/** The import's result: what changed, or every problem by row (nothing was changed). */
export function ImportResultView({ result }: { result: ImportResult }) {
  const failed = !result.ok;
  return (
    <section aria-label="Import result" className="flex flex-col gap-4">
      <Notice tone={failed ? 'error' : 'success'} title={failed ? 'Nothing was imported' : 'Import complete'}>
        {result.message}
      </Notice>
      {!failed && (
        <dl className="grid grid-cols-3 gap-3 sm:max-w-[520px]">
          {[
            { label: 'Added', value: result.created },
            { label: 'Updated', value: result.updated },
            { label: 'Unchanged', value: result.unchanged },
          ].map((entry) => (
            <div key={entry.label} className="flex flex-col gap-1 rounded-card border border-line bg-surface p-4">
              <dt className="text-[14px] text-ink-soft">{entry.label}</dt>
              <dd className="font-display text-[24px] font-semibold leading-none">{entry.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {failed && result.errors.length > 0 && (
        <div className="rounded-card border border-line bg-surface p-2">
          <div className={inkTable.wrap}>
            <table className={inkTable.table}>
              <thead>
                <tr className={inkTable.headRow}>
                  <th className={cn(inkTable.th, 'w-20')}>Row</th>
                  <th className={inkTable.th}>Problem</th>
                </tr>
              </thead>
              <tbody>
                {result.errors.map((entry, index) => (
                  <tr key={index} className={inkTable.row}>
                    <td className={cn(inkTable.td, 'font-bold')}>{entry.row ?? '—'}</td>
                    <td className={inkTable.td}>{entry.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
