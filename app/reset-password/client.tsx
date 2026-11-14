'use client';

import { MIN_PASSWORD_LENGTH, passwordTooShort } from '@/lib/password-policy';
import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { inkButton } from '@/components/ink/button';
import { FormCard } from '@/components/ink/form-card';
import { Field, PasswordInput } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { BackLink } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';

const RESET_PASSWORD = { action: 'reset your password' };

function ResetPasswordPageContent() {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    const t = searchParams.get('token');
    if (t) {
      setToken(t);
    }
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!token) {
      setError('This password reset link is incomplete. Please request a new one.');
      return;
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`${passwordTooShort()}.`);
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, new_password: newPassword }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(errorMessage(response.status, data, RESET_PASSWORD));
        setLoading(false);
        return;
      }

      setSuccess(data?.message || 'Your password has been reset successfully.');

      setTimeout(() => {
        router.push('/login');
      }, 1000);
    } catch (err) {
      setError(thrownErrorMessage(err, RESET_PASSWORD));
    } finally {
      setLoading(false);
    }
  };

  return (
    <FormCard
      title="Reset password"
      description="Set a new password for your account."
      footer={<BackLink href="/login" className="self-center">Back to log in</BackLink>}
    >
      {error && <Notice tone="error">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <Field label="New password" htmlFor="new-password">
          <PasswordInput
            id="new-password"
            autoComplete="new-password"
            placeholder="••••••••"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm-password">
          <PasswordInput
            id="confirm-password"
            autoComplete="new-password"
            placeholder="••••••••"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
        </Field>

        <button type="submit" className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })} disabled={loading}>
          {loading ? 'Resetting...' : 'Reset password'}
        </button>
      </form>
    </FormCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <StoreShell mainClassName="flex flex-col">
      <Suspense>
        <ResetPasswordPageContent />
      </Suspense>
    </StoreShell>
  );
}
