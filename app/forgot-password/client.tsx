'use client';

import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { inkButton } from '@/components/ink/button';
import { FormCard } from '@/components/ink/form-card';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { BackLink } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';

const SEND_RESET_LINK = { action: 'send the reset link' };

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setLoading(true);

    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(errorMessage(response.status, data, SEND_RESET_LINK));
        setLoading(false);
        return;
      }

      setSuccess(
        data?.message ||
          'If an account exists with that email, password reset instructions have been sent.'
      );
    } catch (err) {
      setError(thrownErrorMessage(err, SEND_RESET_LINK));
    } finally {
      setLoading(false);
    }
  };

  return (
    <StoreShell mainClassName="flex flex-col">
      <FormCard
        title="Forgot password"
        description="Enter the email address of your account, and we'll send you a link to reset your password."
        footer={<BackLink href="/login" className="self-center">Back to log in</BackLink>}
      >
        {error && <Notice tone="error">{error}</Notice>}
        {success && <Notice tone="success">{success}</Notice>}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <Field label="Email address" htmlFor="email">
            <Input
              id="email"
              type="text"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>

          <button type="submit" className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })} disabled={loading}>
            {loading ? 'Sending...' : 'Send reset instructions'}
          </button>
        </form>
      </FormCard>
    </StoreShell>
  );
}
