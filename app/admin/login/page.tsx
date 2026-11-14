'use client';

import React from "react"

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { inkButton } from '@/components/ink/button';
import { FormCard } from '@/components/ink/form-card';
import { Field, PasswordInput } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { BackLink } from '@/components/ink/page-head';
import { saveSession } from '@/lib/client/auth-session';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';
import { BRAND } from '@/lib/brand';

const LOG_IN = { action: 'log in' };

export default function AdminLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(errorMessage(response.status, data, LOG_IN));
        setLoading(false);
        return;
      }

      // Store admin data and token
      saveSession('admin', {
        ...data.admin,
        token: data.token,
        refreshToken: data.refreshToken,
        expiresAt: data.expiresAt,
      });
      router.push('/admin/dashboard');
    } catch (err) {
      setError(thrownErrorMessage(err, LOG_IN));
      setLoading(false);
    }
  };

  return (
    // data-admin-skin: the buttons in the storefront's palette (app/theme-admin.css).
    <div data-admin-skin="" className="flex min-h-screen flex-col bg-paper">
      <FormCard
        mark={
          <span className="mb-2 flex items-center gap-3">
            <span className="flex h-11 min-w-11 items-center justify-center rounded-[10px] bg-brand px-2 font-display text-[18px] font-black tracking-[0.02em] text-on-brand">{BRAND.mark}</span>
            <span className="text-[14px] font-bold text-ink-muted">{BRAND.name} · Admin panel</span>
          </span>
        }
        title="Admin log in"
        description={`${BRAND.name} admin panel`}
        footer={<BackLink href="/" className="self-center">Back to store</BackLink>}
      >
        {error && <Notice tone="error">{error}</Notice>}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <Field label="Username" htmlFor="username">
            <Input
              id="username"
              type="text"
              autoComplete="username"
              placeholder="admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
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

          <button type="submit" className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })} disabled={loading}>
            {loading ? 'Logging in...' : 'Log in'}
          </button>
        </form>
      </FormCard>
    </div>
  );
}
