'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { inkButton, inkLink } from '@/components/ink/button';
import { FormCard } from '@/components/ink/form-card';
import { Field, PasswordInput } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { StoreShell } from '@/components/ink/store-shell';
import { safeRedirectPath, saveSession } from '@/lib/client/auth-session';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';

const LOG_IN = { action: 'log in' };

/** Why a page that needs a login sent the visitor here (`?redirect=`), by that page's path. */
const LOGIN_REASONS: Record<string, string> = {
  '/checkout': 'Please log in to place your order.',
  '/orders': 'Please log in to see your orders.',
  '/change-password': 'Please log in to change your password.',
};

function loginReason(redirect: string): string {
  return LOGIN_REASONS[redirect.split('?')[0]] ?? 'Please log in to continue.';
}

function LoginPageContent() {
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [redirectPath, setRedirectPath] = useState<string | null>(null);

  useEffect(() => {
    const redirect = searchParams.get('redirect');
    if (redirect) {
      setRedirectPath(safeRedirectPath(redirect));
    }
  }, [searchParams]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response = await fetch('/api/auth/user-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrPhone: emailOrPhone, password }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(errorMessage(response.status, data, LOG_IN));
        setLoading(false);
        return;
      }

      saveSession('customer', { ...data.user, token: data.token, refreshToken: data.refreshToken, expiresAt: data.expiresAt });
      
      // Redirect to the intended page or default to products page
      const redirectTo = redirectPath || '/products';
      router.push(redirectTo);
    } catch (err) {
      setError(thrownErrorMessage(err, LOG_IN));
      setLoading(false);
    }
  };

  return (
    <FormCard
      title="Log in to your account"
      description="Sign in to your account to access your cart and orders"
      footer={
        <>
          <p className="text-center text-[15px] text-ink-muted">Don&apos;t have an account?</p>
          <Link href="/register" className={inkButton({ tone: 'outline', size: 'lg', className: 'w-full' })}>
            Create account
          </Link>
        </>
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : redirectPath && <Notice tone="info">{loginReason(redirectPath)}</Notice>}

      <form onSubmit={handleLogin} className="flex flex-col gap-5">
        <Field label="Email address or phone number" htmlFor="login">
          <Input
            id="login"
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

        <Link href="/forgot-password" className={`${inkLink} -my-[13px] self-end py-[13px] text-[15px]`}>
          Forgot password?
        </Link>

        <button type="submit" className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })} disabled={loading}>
          {loading ? 'Logging in...' : 'Log in'}
        </button>
      </form>
    </FormCard>
  );
}

export default function LoginPage() {
  return (
    <StoreShell mainClassName="flex flex-col">
      <Suspense>
        <LoginPageContent />
      </Suspense>
    </StoreShell>
  );
}
