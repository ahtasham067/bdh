'use client';

import { startTransition, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AdminShell, AdminTitle } from '@/components/ink/admin';
import { inkButton } from '@/components/ink/button';
import { PageHead } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';

const TITLE = 'Something went wrong';
const LEAD = "This page couldn't be loaded right now. Please try again in a moment.";

/** A page that failed to render, on the server or in the browser: never the error itself. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const admin = usePathname()?.startsWith('/admin') ?? false;

  useEffect(() => {
    console.error(error);
  }, [error]);

  // A server component error needs the page fetched again, not just re-rendered.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  const actions = (
    <>
      <button type="button" onClick={retry} className={inkButton({ tone: 'solid', size: 'lg' })}>
        Try again
      </button>
      <Link href={admin ? '/admin/dashboard' : '/'} className={inkButton({ tone: 'outline', size: 'lg' })}>
        {admin ? 'Back to dashboard' : 'Go to the home page'}
      </Link>
    </>
  );

  if (admin) {
    return (
      <AdminShell>
        <AdminTitle title={TITLE} lead={LEAD} />
        <div className="flex flex-wrap gap-3">{actions}</div>
      </AdminShell>
    );
  }

  return (
    <StoreShell>
      <PageHead title={TITLE} lead={LEAD} />
      <div className="ink-container flex flex-wrap gap-3 pb-20 pt-10">{actions}</div>
    </StoreShell>
  );
}
