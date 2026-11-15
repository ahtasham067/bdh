'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Edit2, ExternalLink, Plus, Trash2 } from 'lucide-react';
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
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AdminMessage, AdminShell, AdminTitle } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { BRAND_DESCRIPTION_MAX, BRAND_NAME_MAX, brandPath, type BrandSummary } from '@/lib/brands';

// Catalog → Brands: the brands products can belong to (the product form's Brand). Customers browse
// a brand's products by category on its page (/brands/<slug>). A brand still on a product can't be
// deleted: choose another brand for those products first.

const LOAD = { action: 'load the brands' };

/** The API's problems as a list (422), else one readable message. */
async function problemsOf(response: Response, action: { action: string }): Promise<string[]> {
  const data = await response
    .clone()
    .json()
    .catch(() => null);
  const listed = Array.isArray(data?.errors) ? data.errors.filter((entry: unknown): entry is string => typeof entry === 'string') : [];
  if (listed.length > 0) return listed;
  if (response.status === 422 && typeof data?.message === 'string') return [data.message];
  return [await responseErrorMessage(response, action)];
}

function BrandFields({
  idPrefix,
  name,
  description,
  onChange,
}: {
  idPrefix: string;
  name: string;
  description: string;
  onChange: (patch: { name?: string; description?: string }) => void;
}) {
  return (
    <>
      <Field label="Brand name" htmlFor={`${idPrefix}-name`}>
        <Input
          id={`${idPrefix}-name`}
          value={name}
          maxLength={BRAND_NAME_MAX}
          onChange={(event) => onChange({ name: event.target.value })}
          placeholder="e.g. Dollar"
        />
      </Field>
      <Field label="Description" htmlFor={`${idPrefix}-description`} hint="Optional. Shown on the brand's page.">
        <Textarea
          id={`${idPrefix}-description`}
          value={description}
          maxLength={BRAND_DESCRIPTION_MAX}
          onChange={(event) => onChange({ description: event.target.value })}
          className="min-h-20"
        />
      </Field>
    </>
  );
}

export default function AdminBrandsPage() {
  const [brands, setBrands] = useState<BrandSummary[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState({ name: '', description: '' });
  const [createProblems, setCreateProblems] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{ id: number; name: string; description: string } | null>(null);
  const [editProblems, setEditProblems] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // With the admin's session: switched-off brands are listed too.
        const response = await authFetch('admin', '/api/brands', { cache: 'no-store' });
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD));
        const data: BrandSummary[] = await response.json();
        if (active) setBrands(data);
      } catch (failure) {
        if (active) setLoadError(thrownErrorMessage(failure, LOAD));
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt]);

  const byName = (list: BrandSummary[]) => [...list].sort((a, b) => a.name.localeCompare(b.name));

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setMessage(null);
    if (draft.name.trim() === '') {
      setCreateProblems(["Name can't be blank"]);
      return;
    }
    setCreating(true);
    setCreateProblems([]);
    try {
      const response = await authFetch('admin', '/api/brands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand: draft }),
      });
      if (!response.ok) {
        setCreateProblems(await problemsOf(response, { action: 'add the brand' }));
        return;
      }
      const created: BrandSummary = await response.json();
      setBrands((current) => byName([...(current ?? []), created]));
      setDraft({ name: '', description: '' });
      setMessage({ tone: 'success', text: `${created.name} added. Choose it in a product's Brand field.` });
    } catch (failure) {
      setCreateProblems([thrownErrorMessage(failure, { action: 'add the brand' })]);
    } finally {
      setCreating(false);
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setMessage(null);
    setBusyId(editing.id);
    setEditProblems([]);
    try {
      const response = await authFetch('admin', `/api/brands/${editing.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand: { name: editing.name, description: editing.description } }),
      });
      if (!response.ok) {
        setEditProblems(await problemsOf(response, { action: 'save the brand' }));
        return;
      }
      const saved: BrandSummary = await response.json();
      setBrands((current) => byName((current ?? []).map((brand) => (brand.id === saved.id ? saved : brand))));
      setEditing(null);
      setMessage({ tone: 'success', text: `${saved.name} saved.` });
    } catch (failure) {
      setEditProblems([thrownErrorMessage(failure, { action: 'save the brand' })]);
    } finally {
      setBusyId(null);
    }
  };

  // On: the brand's page, its tile, its links and its search come back. Off: hidden from customers,
  // its products sell on without a brand; nothing else changes.
  const toggleActive = async (brand: BrandSummary) => {
    const active = brand.active === false;
    setMessage(null);
    setBusyId(brand.id);
    try {
      const response = await authFetch('admin', `/api/brands/${brand.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brand: { active } }),
      });
      if (!response.ok) throw new UserFacingError((await problemsOf(response, { action: 'save the brand' })).join(' '));
      const saved: BrandSummary = await response.json();
      setBrands((current) => byName((current ?? []).map((entry) => (entry.id === saved.id ? saved : entry))));
      setMessage({
        tone: 'success',
        text: active ? `${saved.name} is on: customers see its page again.` : `${saved.name} is off: customers no longer see it. Its products stay on sale.`,
      });
    } catch (failure) {
      setMessage({ tone: 'error', text: thrownErrorMessage(failure, { action: 'save the brand' }) });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (brand: BrandSummary) => {
    setMessage(null);
    setBusyId(brand.id);
    try {
      const response = await authFetch('admin', `/api/brands/${brand.id}`, { method: 'DELETE' });
      if (!response.ok) throw new UserFacingError((await problemsOf(response, { action: 'delete the brand' })).join(' '));
      setBrands((current) => (current ?? []).filter((entry) => entry.id !== brand.id));
      setMessage({ tone: 'success', text: `${brand.name} deleted.` });
    } catch (failure) {
      setMessage({ tone: 'error', text: thrownErrorMessage(failure, { action: 'delete the brand' }) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell adminOnly>
      <AdminTitle title="Brands" lead="The brands products belong to. Customers browse each brand's products by category." />

      <form onSubmit={handleCreate} noValidate className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
        <h2 className="font-display text-[18px] font-semibold">Add a brand</h2>
        <BrandFields
          idPrefix="new-brand"
          name={draft.name}
          description={draft.description}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
        />
        {createProblems.length > 0 && (
          <Notice tone="error" title="The brand was not added">
            <ul className="list-disc pl-5">
              {createProblems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </Notice>
        )}
        <div>
          <button type="submit" disabled={creating} className={inkButton({ tone: 'solid', size: 'md' })}>
            <Plus size={18} aria-hidden="true" />
            {creating ? 'Adding...' : 'Add brand'}
          </button>
        </div>
      </form>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {loadError ? (
        <Notice tone="error">
          {loadError}{' '}
          <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      ) : brands === null ? (
        <AdminMessage>Loading brands...</AdminMessage>
      ) : brands.length === 0 ? (
        <p className="py-10 text-center text-ink-muted">No brands yet. Add the first one above.</p>
      ) : (
        <ul aria-label="Brands" className="flex flex-col gap-3">
          {brands.map((brand) =>
            editing?.id === brand.id ? (
              <li key={brand.id}>
                <form onSubmit={handleSave} noValidate className="flex flex-col gap-4 rounded-card border border-brand bg-surface p-4 sm:p-5">
                  <BrandFields
                    idPrefix={`brand-${brand.id}`}
                    name={editing.name}
                    description={editing.description}
                    onChange={(patch) => setEditing((current) => (current ? { ...current, ...patch } : current))}
                  />
                  {editProblems.length > 0 && (
                    <Notice tone="error" title="The brand was not saved">
                      <ul className="list-disc pl-5">
                        {editProblems.map((problem) => (
                          <li key={problem}>{problem}</li>
                        ))}
                      </ul>
                    </Notice>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" disabled={busyId === brand.id} className={inkButton({ tone: 'solid', size: 'card' })}>
                      {busyId === brand.id ? 'Saving...' : 'Save brand'}
                    </button>
                    <button type="button" onClick={() => setEditing(null)} className={inkButton({ tone: 'control', size: 'card' })}>
                      Cancel
                    </button>
                  </div>
                </form>
              </li>
            ) : (
              <li key={brand.id} className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-line bg-surface p-4">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h2 className="flex flex-wrap items-center gap-2 font-display text-[17px] font-bold">
                    {brand.name}
                    {brand.active === false && (
                      <span className="rounded-full bg-paper-hover px-2.5 py-[3px] font-sans text-[12px] font-bold text-ink-soft">Inactive</span>
                    )}
                  </h2>
                  <p className="text-[14px] text-ink-muted">
                    {brand.productCount} product{brand.productCount === 1 ? '' : 's'} on sale
                  </p>
                  {brand.description && <p className="text-[15px] text-ink-soft">{brand.description}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 pr-1 text-[14px] font-bold text-ink-soft">
                    <Switch
                      checked={brand.active !== false}
                      disabled={busyId === brand.id}
                      onCheckedChange={() => toggleActive(brand)}
                      aria-label={`${brand.name} shown to customers`}
                    />
                    Active
                  </label>
                  {brand.active !== false && (
                    <Link href={brandPath(brand.slug)} target="_blank" className={inkButton({ tone: 'control', size: 'card', className: 'px-3' })}>
                      <ExternalLink size={16} aria-hidden="true" />
                      View page
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditProblems([]);
                      setEditing({ id: brand.id, name: brand.name, description: brand.description ?? '' });
                    }}
                    className={inkButton({ tone: 'outline', size: 'card', className: 'px-3' })}
                  >
                    <Edit2 size={16} aria-hidden="true" />
                    Edit
                  </button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        type="button"
                        disabled={busyId === brand.id}
                        aria-label={`Delete ${brand.name}`}
                        className={inkButton({ tone: 'control', size: 'card', className: 'w-11 px-0 text-sale' })}
                      >
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogTitle>Delete brand</AlertDialogTitle>
                      <AlertDialogDescription>
                        Delete {brand.name}? Its page goes. A brand that is still on a product can&apos;t be deleted.
                      </AlertDialogDescription>
                      <div className="flex justify-end gap-3">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => remove(brand)} className="bg-sale hover:bg-sale-hover">
                          Delete
                        </AlertDialogAction>
                      </div>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </AdminShell>
  );
}
