'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Edit2, KeyRound, Plus, Trash2 } from 'lucide-react';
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
import { AdminMessage, AdminShell, AdminTitle, useAdminAllowed } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field, NativeSelect } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { ADMIN_ROLES, PERMISSION_LABELS, PERMISSIONS, ROLE_LABELS, type AdminRole, type Permission } from '@/lib/admin-permissions';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { MIN_PASSWORD_LENGTH } from '@/lib/password-policy';
import { passwordProblems, staffProblems, STAFF_NAME_MAX, type StaffAccount } from '@/lib/staff-accounts';

// Store → Team (super admin only): the people who use the admin. Each account is a super admin, an
// admin (every section), a stock manager (products, without deleting) or custom: only the sections
// ticked for it. A switched-off account can't log in and its open sessions stop at once. The shop
// always keeps one active super admin, and nobody switches off, deletes or demotes their own account.

const ROLE_HINTS: Record<AdminRole, string> = {
  super_admin: 'Everything, including the team and deleted items.',
  admin: 'Every section except the team and deleted items.',
  stock_manager: 'Products only, without deleting them.',
  staff: 'Only the sections ticked below.',
};

interface AccountDraft {
  name: string;
  username: string;
  email: string;
  password: string;
  role: AdminRole;
  permissions: Permission[];
}

const EMPTY: AccountDraft = { name: '', username: '', email: '', password: '', role: 'staff', permissions: [] };

const LOAD = { action: 'load the team' };
const SAVE = { action: 'save the account' };

/** The API's problems as a list (422), else one readable message. */
async function problemsOf(response: Response, action: { action: string }): Promise<string[]> {
  const data = await response
    .clone()
    .json()
    .catch(() => null);
  const listed = Array.isArray(data?.errors) ? data.errors.filter((entry: unknown): entry is string => typeof entry === 'string') : [];
  if (listed.length > 0) return listed;
  return [await responseErrorMessage(response, action)];
}

function Problems({ title, problems }: { title: string; problems: string[] }) {
  if (problems.length === 0) return null;
  return (
    <Notice tone="error" title={title}>
      <ul className="list-disc pl-5">
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    </Notice>
  );
}

function AccountFields({
  idPrefix,
  draft,
  onChange,
  creating,
  lockRole,
}: {
  idPrefix: string;
  draft: AccountDraft;
  onChange: (patch: Partial<AccountDraft>) => void;
  creating: boolean;
  /** The signed-in super admin's own account keeps its role. */
  lockRole?: boolean;
}) {
  const toggle = (permission: Permission, on: boolean) =>
    onChange({ permissions: on ? [...draft.permissions, permission] : draft.permissions.filter((entry) => entry !== permission) });
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor={`${idPrefix}-name`} hint="Optional. Who uses this account.">
          <Input id={`${idPrefix}-name`} value={draft.name} maxLength={STAFF_NAME_MAX} onChange={(event) => onChange({ name: event.target.value })} />
        </Field>
        {creating && (
          <Field label="Username" htmlFor={`${idPrefix}-username`} hint="For logging in: lower-case letters, digits, dots, dashes or underscores.">
            <Input
              id={`${idPrefix}-username`}
              value={draft.username}
              autoComplete="off"
              autoCapitalize="none"
              onChange={(event) => onChange({ username: event.target.value.toLowerCase() })}
            />
          </Field>
        )}
        <Field label="Email" htmlFor={`${idPrefix}-email`}>
          <Input id={`${idPrefix}-email`} type="email" value={draft.email} onChange={(event) => onChange({ email: event.target.value })} />
        </Field>
        {creating && (
          <Field label="Password" htmlFor={`${idPrefix}-password`} hint={`At least ${MIN_PASSWORD_LENGTH} characters. Give it to the person in private.`}>
            <Input
              id={`${idPrefix}-password`}
              type="password"
              autoComplete="new-password"
              value={draft.password}
              onChange={(event) => onChange({ password: event.target.value })}
            />
          </Field>
        )}
      </div>
      <Field label="Role" htmlFor={`${idPrefix}-role`} hint={lockRole ? 'You can’t change your own role.' : ROLE_HINTS[draft.role]}>
        <NativeSelect id={`${idPrefix}-role`} value={draft.role} disabled={lockRole} onChange={(event) => onChange({ role: event.target.value as AdminRole })}>
          {ADMIN_ROLES.map((role) => (
            <option key={role} value={role}>
              {role === 'staff' ? 'Custom (choose sections)' : ROLE_LABELS[role]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {draft.role === 'staff' && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[15px] font-bold text-ink">Sections</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PERMISSIONS.map((permission) => (
              <label key={permission} className="flex cursor-pointer items-start gap-3 rounded-[8px] border border-line bg-paper px-3 py-2.5">
                <input
                  type="checkbox"
                  checked={draft.permissions.includes(permission)}
                  onChange={(event) => toggle(permission, event.target.checked)}
                  className="mt-1 size-[18px] shrink-0 accent-brand"
                />
                <span className="flex flex-col">
                  <span className="text-[15px] font-bold text-ink">{PERMISSION_LABELS[permission].label}</span>
                  <span className="text-[14px] text-ink-soft">{PERMISSION_LABELS[permission].description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}

const roleText = (account: StaffAccount) =>
  account.role === 'staff'
    ? account.permissions.map((permission) => PERMISSION_LABELS[permission].label).join(', ') || 'No sections'
    : ROLE_LABELS[account.role];

export default function AdminStaffPage() {
  // The super admin only: nobody else's browser asks for the team.
  const allowed = useAdminAllowed('staff.manage');
  const [accounts, setAccounts] = useState<StaffAccount[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<AccountDraft>(EMPTY);
  const [createProblems, setCreateProblems] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<(AccountDraft & { id: number; self: boolean }) | null>(null);
  const [editProblems, setEditProblems] = useState<string[]>([]);
  const [resetting, setResetting] = useState<{ id: number; password: string } | null>(null);
  const [resetProblems, setResetProblems] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    (async () => {
      try {
        setLoadError('');
        const response = await authFetch('admin', '/api/admin/staff', { cache: 'no-store' });
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD));
        const data = (await response.json()) as { staff?: StaffAccount[] };
        if (active) setAccounts(data.staff ?? []);
      } catch (failure) {
        if (active) setLoadError(thrownErrorMessage(failure, LOAD));
      }
    })();
    return () => {
      active = false;
    };
  }, [attempt, allowed]);

  const replace = (account: StaffAccount) => setAccounts((current) => (current ?? []).map((entry) => (entry.id === account.id ? account : entry)));

  const send = (path: string, method: string, body: unknown) =>
    authFetch('admin', path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setMessage(null);
    const problems = staffProblems(draft, { creating: true });
    setCreateProblems(problems);
    if (problems.length > 0) return;
    setCreating(true);
    try {
      const response = await send('/api/admin/staff', 'POST', draft);
      if (!response.ok) {
        setCreateProblems(await problemsOf(response, SAVE));
        return;
      }
      const { account } = (await response.json()) as { account: StaffAccount };
      setAccounts((current) => [...(current ?? []), account]);
      setDraft(EMPTY);
      setMessage({ tone: 'success', text: `Added ${account.username}. They can log in at /admin/login with the password you chose.` });
    } catch (failure) {
      setCreateProblems([thrownErrorMessage(failure, SAVE)]);
    } finally {
      setCreating(false);
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const fields = { name: editing.name, email: editing.email, role: editing.role, permissions: editing.permissions };
    const problems = staffProblems(fields, { creating: false });
    setEditProblems(problems);
    if (problems.length > 0) return;
    setBusyId(editing.id);
    try {
      const response = await send(`/api/admin/staff/${editing.id}`, 'PATCH', editing.self ? { name: editing.name, email: editing.email } : fields);
      if (!response.ok) {
        setEditProblems(await problemsOf(response, SAVE));
        return;
      }
      const { account } = (await response.json()) as { account: StaffAccount };
      replace(account);
      setEditing(null);
      setMessage({ tone: 'success', text: `Saved ${account.username}.` });
    } catch (failure) {
      setEditProblems([thrownErrorMessage(failure, SAVE)]);
    } finally {
      setBusyId(null);
    }
  };

  const toggleActive = async (account: StaffAccount) => {
    setMessage(null);
    setBusyId(account.id);
    try {
      const response = await send(`/api/admin/staff/${account.id}`, 'PATCH', { active: !account.active });
      if (!response.ok) throw new UserFacingError((await problemsOf(response, SAVE)).join(' '));
      const { account: saved } = (await response.json()) as { account: StaffAccount };
      replace(saved);
      setMessage({
        tone: 'success',
        text: saved.active ? `${saved.username} is switched on and can log in again.` : `${saved.username} is switched off: logged out and can't log in.`,
      });
    } catch (failure) {
      setMessage({ tone: 'error', text: thrownErrorMessage(failure, SAVE) });
    } finally {
      setBusyId(null);
    }
  };

  const handleReset = async (event: FormEvent) => {
    event.preventDefault();
    if (!resetting) return;
    const problems = passwordProblems(resetting.password);
    setResetProblems(problems);
    if (problems.length > 0) return;
    setBusyId(resetting.id);
    try {
      const response = await send(`/api/admin/staff/${resetting.id}/password`, 'POST', { password: resetting.password });
      if (!response.ok) {
        setResetProblems(await problemsOf(response, { action: 'change the password' }));
        return;
      }
      const name = accounts?.find((account) => account.id === resetting.id)?.username ?? 'the account';
      setResetting(null);
      setMessage({ tone: 'success', text: `New password set for ${name}.` });
    } catch (failure) {
      setResetProblems([thrownErrorMessage(failure, { action: 'change the password' })]);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (account: StaffAccount) => {
    setMessage(null);
    setBusyId(account.id);
    try {
      const response = await authFetch('admin', `/api/admin/staff/${account.id}`, { method: 'DELETE' });
      if (!response.ok) throw new UserFacingError((await problemsOf(response, { action: 'delete the account' })).join(' '));
      setAccounts((current) => (current ?? []).filter((entry) => entry.id !== account.id));
      setMessage({ tone: 'success', text: `Deleted ${account.username}.` });
    } catch (failure) {
      setMessage({ tone: 'error', text: thrownErrorMessage(failure, { action: 'delete the account' }) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell requires="staff.manage">
      <AdminTitle title="Team" lead="The people who use this admin, and the sections each one can open." />

      <form onSubmit={handleCreate} noValidate className="flex flex-col gap-5 rounded-card border border-line bg-surface p-5 sm:p-6">
        <h2 className="font-display text-[18px] font-semibold">Add a team member</h2>
        <AccountFields idPrefix="new-account" draft={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} creating />
        <Problems title="The account was not added" problems={createProblems} />
        <div>
          <button type="submit" disabled={creating} className={inkButton({ tone: 'solid', size: 'md' })}>
            <Plus size={18} aria-hidden="true" />
            {creating ? 'Adding...' : 'Add team member'}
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
      ) : accounts === null ? (
        <AdminMessage>Loading the team...</AdminMessage>
      ) : (
        <ul aria-label="Team" className="flex flex-col gap-3">
          {accounts.map((account) =>
            editing?.id === account.id ? (
              <li key={account.id}>
                <form onSubmit={handleSave} noValidate className="flex flex-col gap-4 rounded-card border border-brand bg-surface p-4 sm:p-5">
                  <h2 className="font-display text-[17px] font-bold">Edit {account.username}</h2>
                  <AccountFields
                    idPrefix={`account-${account.id}`}
                    draft={editing}
                    onChange={(patch) => setEditing((current) => (current ? { ...current, ...patch } : current))}
                    creating={false}
                    lockRole={account.self}
                  />
                  <Problems title="The account was not saved" problems={editProblems} />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" disabled={busyId === account.id} className={inkButton({ tone: 'solid', size: 'card' })}>
                      {busyId === account.id ? 'Saving...' : 'Save'}
                    </button>
                    <button type="button" onClick={() => setEditing(null)} className={inkButton({ tone: 'control', size: 'card' })}>
                      Cancel
                    </button>
                  </div>
                </form>
              </li>
            ) : (
              <li key={account.id} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <h2 className="flex flex-wrap items-center gap-2 font-display text-[17px] font-bold">
                      <span className="break-all">{account.name || account.username}</span>
                      {account.self && (
                        <span className="rounded-full bg-tint-blue px-2.5 py-[3px] font-sans text-[12px] font-bold text-tint-blue-ink">You</span>
                      )}
                      {!account.active && (
                        <span className="rounded-full bg-paper-hover px-2.5 py-[3px] font-sans text-[12px] font-bold text-ink-soft">Switched off</span>
                      )}
                    </h2>
                    <p className="break-all text-[14px] text-ink-muted">
                      {account.username} · {account.email}
                    </p>
                    <p className="text-[15px] text-ink-soft">
                      <span className="font-bold text-ink">{account.role === 'staff' ? 'Custom' : ROLE_LABELS[account.role]}</span>
                      {account.role === 'staff' && `: ${roleText(account)}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!account.self && (
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 pr-1 text-[14px] font-bold text-ink-soft">
                        <Switch
                          checked={account.active}
                          disabled={busyId === account.id}
                          onCheckedChange={() => toggleActive(account)}
                          aria-label={`${account.username} can log in`}
                        />
                        Active
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditProblems([]);
                        setEditing({
                          id: account.id,
                          self: account.self,
                          name: account.name ?? '',
                          username: account.username,
                          email: account.email,
                          password: '',
                          role: account.role,
                          permissions: account.permissions,
                        });
                      }}
                      className={inkButton({ tone: 'outline', size: 'card', className: 'px-3' })}
                    >
                      <Edit2 size={16} aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetProblems([]);
                        setResetting({ id: account.id, password: '' });
                      }}
                      className={inkButton({ tone: 'control', size: 'card', className: 'px-3' })}
                    >
                      <KeyRound size={16} aria-hidden="true" />
                      New password
                    </button>
                    {!account.self && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <button
                            type="button"
                            disabled={busyId === account.id}
                            aria-label={`Delete ${account.username}`}
                            className={inkButton({ tone: 'control', size: 'card', className: 'w-11 px-0 text-sale' })}
                          >
                            <Trash2 size={18} aria-hidden="true" />
                          </button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogTitle>Delete account</AlertDialogTitle>
                          <AlertDialogDescription>
                            Delete {account.username}? They are logged out and can&apos;t log in again. To keep the account for later, switch it off instead.
                          </AlertDialogDescription>
                          <div className="flex justify-end gap-3">
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={() => remove(account)} className="bg-sale hover:bg-sale-hover">
                              Delete
                            </AlertDialogAction>
                          </div>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </div>
                {resetting?.id === account.id && (
                  <form onSubmit={handleReset} noValidate className="flex flex-col gap-3 border-t border-line pt-4">
                    <Field
                      label={`New password for ${account.username}`}
                      htmlFor={`password-${account.id}`}
                      hint={`At least ${MIN_PASSWORD_LENGTH} characters. Give it to the person in private.`}
                    >
                      <Input
                        id={`password-${account.id}`}
                        type="password"
                        autoComplete="new-password"
                        value={resetting.password}
                        onChange={(event) => setResetting({ id: account.id, password: event.target.value })}
                      />
                    </Field>
                    <Problems title="The password was not changed" problems={resetProblems} />
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" disabled={busyId === account.id} className={inkButton({ tone: 'solid', size: 'card' })}>
                        {busyId === account.id ? 'Saving...' : 'Set password'}
                      </button>
                      <button type="button" onClick={() => setResetting(null)} className={inkButton({ tone: 'control', size: 'card' })}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </AdminShell>
  );
}
