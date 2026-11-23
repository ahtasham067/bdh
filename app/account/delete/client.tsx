'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { inkButton, inkLink } from '@/components/ink/button';
import { FormCard } from '@/components/ink/form-card';
import { Field, PasswordInput } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { StoreShell } from '@/components/ink/store-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ACCOUNT_CLOSED_MESSAGE, ACCOUNT_CLOSING_TEXT } from '@/lib/account-closing';
import { clearSession, readSession } from '@/lib/client/auth-session';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';
import { PRIVACY_POLICY_PATH } from '@/lib/privacy-policy';

// "Delete my account" on the website (milestone M0c; the account deletion page Google Play asks for):
// the account's email or phone and its password close it, as the app's Delete account screen does.
// Logging in proves the account is theirs; that session only carries the DELETE /api/account request,
// which ends every session of the account. Nothing is saved in this browser.

const DELETE_ACCOUNT = { action: 'delete your account' };

export default function AccountDeletePage() {
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [closed, setClosed] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const login = await fetch('/api/auth/user-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrPhone, password }),
      });
      const session = await login.json().catch(() => null);
      if (!login.ok || typeof session?.token !== 'string') {
        setError(errorMessage(login.status, session, DELETE_ACCOUNT));
        return;
      }

      const response = await fetch('/api/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ password }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        // Not closed: end the session this page opened.
        fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${session.token}` }, keepalive: true }).catch(() => {});
        setError(errorMessage(response.status, data, DELETE_ACCOUNT));
        return;
      }

      // Logged in on this browser as that account: forget it here too (the server has ended it).
      if (readSession('customer')?.id === session.user?.id) clearSession('customer');
      setPassword('');
      setClosed(true);
    } catch (err) {
      setError(thrownErrorMessage(err, DELETE_ACCOUNT));
    } finally {
      setLoading(false);
    }
  };

  if (closed) {
    return (
      <StoreShell mainClassName="flex flex-col">
        <FormCard title="Account closed">
          <Notice tone="success">{ACCOUNT_CLOSED_MESSAGE}</Notice>
          <p className="text-[15px] leading-[1.55] text-ink-soft">
            You can still order as a guest, or create a new account with the same email address or phone number.
          </p>
          <Link href="/" className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })}>
            Go to the home page
          </Link>
        </FormCard>
      </StoreShell>
    );
  }

  return (
    <StoreShell mainClassName="flex flex-col">
      <FormCard
        title="Delete your account"
        description={ACCOUNT_CLOSING_TEXT}
        footer={
          <p className="text-center text-[15px] text-ink-muted">
            What we keep and why:{' '}
            <Link href={PRIVACY_POLICY_PATH} className={inkLink}>
              our privacy policy
            </Link>
          </p>
        }
      >
        {error && <Notice tone="error">{error}</Notice>}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <Field label="Email address or phone number" htmlFor="account">
            <Input
              id="account"
              type="text"
              autoComplete="username"
              placeholder="your@email.com or 0300xxxxxxx"
              value={emailOrPhone}
              onChange={(e) => setEmailOrPhone(e.target.value)}
              required
            />
          </Field>

          <Field label="Password" htmlFor="password">
            <PasswordInput
              id="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>

          <Button type="submit" variant="destructive" size="lg" className="w-full" disabled={loading}>
            {loading ? 'Deleting...' : 'Delete account'}
          </Button>
          <Link href="/" className={inkButton({ tone: 'outline', size: 'lg', className: 'w-full' })}>
            Keep my account
          </Link>
        </form>
      </FormCard>
    </StoreShell>
  );
}
