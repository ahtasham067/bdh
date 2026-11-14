import Link from 'next/link';
import { inkButton } from '@/components/ink/button';
import { PageHead } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';

export default function NotFound() {
  return (
    <StoreShell>
      <PageHead title="Page not found" lead="The page you were looking for isn't here. It may have moved, or the link may be wrong." />
      <div className="ink-container flex flex-wrap gap-3 pb-20 pt-10">
        <Link href="/products" className={inkButton({ tone: 'solid', size: 'lg' })}>
          Shop products
        </Link>
        <Link href="/" className={inkButton({ tone: 'outline', size: 'lg' })}>
          Go to the home page
        </Link>
      </div>
    </StoreShell>
  );
}
