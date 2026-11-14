'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { inkButton } from '@/components/ink/button';
import { FormCard } from '@/components/ink/form-card';
import { Field, PasswordInput } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { StoreShell } from '@/components/ink/store-shell';
import { safeRedirectPath, saveSession } from '@/lib/client/auth-session';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';

const REGISTER = { action: 'create your account' };

function RegisterPageContent() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const [redirectPath, setRedirectPath] = useState<string | null>(null);

  useEffect(() => {
    // Only a path on this site: another address in `?redirect=` would send the new customer off the site.
    const redirect = searchParams.get('redirect');
    if (redirect) {
      setRedirectPath(safeRedirectPath(redirect));
    }
  }, [searchParams]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('The passwords don\'t match. Please type the same password twice.');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/user-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, address, password }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(errorMessage(response.status, data, REGISTER));
        setLoading(false);
        return;
      }

      saveSession('customer', { ...data.user, token: data.token, refreshToken: data.refreshToken, expiresAt: data.expiresAt });
      
      // Redirect to the intended page or default to products page
      const redirectTo = redirectPath || '/products';
      router.push(redirectTo);
    } catch (err) {
      setError(thrownErrorMessage(err, REGISTER));
      setLoading(false);
    }
  };

  return (
    <FormCard
      title="Create your account"
      description="Join us to shop and track your orders"
      footer={
        <>
          <p className="text-center text-[15px] text-ink-muted">Already have an account?</p>
          <Link href="/login" className={inkButton({ tone: 'outline', size: 'lg', className: 'w-full' })}>
            Log in
          </Link>
        </>
      }
    >
      {error && <Notice tone="error">{error}</Notice>}

      <form onSubmit={handleRegister} className="flex flex-col gap-5">
        <Field label="Full name" htmlFor="name">
          <Input id="name" type="text" autoComplete="name" placeholder="Your Name" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Email address" htmlFor="email">
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="your@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field label="Phone number" htmlFor="phone">
          <Input id="phone" type="tel" autoComplete="tel" placeholder="0300xxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} required />
        </Field>
        <Field label="Address" htmlFor="address">
          <Input
            id="address"
            type="text"
            autoComplete="street-address"
            placeholder="Your delivery address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            required
          />
        </Field>
        <Field label="Password" htmlFor="password">
          <PasswordInput
            id="password"
            autoComplete="new-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <Field label="Confirm password" htmlFor="confirm-password">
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
          {loading ? 'Creating account...' : 'Create account'}
        </button>
      </form>
    </FormCard>
  );
}

export default function RegisterPage() {
  return (
    <StoreShell mainClassName="flex flex-col">
      <Suspense>
        <RegisterPageContent />
      </Suspense>
    </StoreShell>
  );
}
