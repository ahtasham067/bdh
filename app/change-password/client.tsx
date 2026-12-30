'use client';

import { MIN_PASSWORD_LENGTH, passwordTooShort } from '@/lib/password-policy';
import React, { useState, useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { inkButton } from '@/components/ink/button';
import { FormCard } from '@/components/ink/form-card';
import { Field, PasswordInput } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { StoreShell } from '@/components/ink/store-shell';
import { getAccessToken, readSession, sessionAccount, subscribeSession } from '@/lib/client/auth-session';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';

const CHANGE_PASSWORD = { action: 'change your password' };

const customerAccount = () => sessionAccount(readSession('customer'));
const noAccountOnServer = () => '';

export default function ChangePasswordPage() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  // Whose password this is: the browser asks for a login field in a password form (it says so in the
  // console otherwise) and its password manager updates that account's saved password.
  const account = useSyncExternalStore(subscribeSession, customerAccount, noAccountOnServer);

  useEffect(() => {
    // Redirect to login if user is not logged in
    if (typeof window !== 'undefined') {
      const stored = readSession('customer');
      if (!stored) {
        router.push('/login?redirect=/change-password');
      }
    }
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`${passwordTooShort('New password')}.`);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('New password and confirm password do not match.');
      return;
    }

    const stored = typeof window !== 'undefined' ? readSession('customer') : null;
    if (!stored) {
      setError('Please log in to change your password.');
      return;
    }

    const token = await getAccessToken('customer');
    if (!token) {
      setError('Please log in again to change your password.');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(errorMessage(response.status, data, CHANGE_PASSWORD));
        setLoading(false);
        return;
      }

      setSuccess(data?.message || 'Password changed successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(thrownErrorMessage(err, CHANGE_PASSWORD));
    } finally {
      setLoading(false);
    }
  };

  return (
    <StoreShell mainClassName="flex flex-col">
      <FormCard title="Change password" description="Update your password to keep your account secure.">
        {error && <Notice tone="error">{error}</Notice>}
        {success && <Notice tone="success">{success}</Notice>}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <input type="text" name="username" autoComplete="username" value={account} readOnly hidden />
          <Field label="Current password" htmlFor="current-password">
            <PasswordInput
              id="current-password"
              autoComplete="current-password"
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </Field>
          <Field label="New password" htmlFor="new-password">
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              placeholder="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </Field>
          <Field label="Confirm new password" htmlFor="confirm-password">
            <PasswordInput
              id="confirm-password"
              autoComplete="new-password"
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </Field>

          <button type="submit" className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })} disabled={loading}>
            {loading ? 'Saving...' : 'Change password'}
          </button>
        </form>
      </FormCard>
    </StoreShell>
  );
}
