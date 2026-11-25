'use client';

import Link from 'next/link';
import { PageHead } from '@/components/ink/page-head';
import { PolicyArticle, PolicyContactButtons, PolicyList, policyLink, PolicySection } from '@/components/ink/policy';
import { StoreShell } from '@/components/ink/store-shell';
import type { ShippingPolicySection } from '@/lib/shipping-policy';
import { outletAddress, STORE_OUTLETS } from '@/lib/store-contact';

/** The shipping and delivery policy: its sections come from the live settings (lib/shipping-policy.ts). */
export default function ShippingPolicyPage({ sections }: { sections: ShippingPolicySection[] }) {
  return (
    <StoreShell>
      <PageHead
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Shipping & Delivery Policy' }]}
        title="Shipping & Delivery Policy"
        lead="Where we deliver, how fast, what it costs, and what to do if something goes wrong."
      />

      <PolicyArticle>
        {sections.map(({ id, title, text, link }) => (
          <PolicySection key={id} title={title}>
            {text.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {link && (
              <p>
                {link.external ? (
                  <a href={link.href} target="_blank" rel="noopener noreferrer" className={policyLink}>
                    {link.label}
                  </a>
                ) : (
                  <Link href={link.href} className={policyLink}>
                    {link.label}
                  </Link>
                )}
              </p>
            )}
          </PolicySection>
        ))}

        <PolicySection title="Our outlets">
          <PolicyList>
            {STORE_OUTLETS.map((outlet) => (
              <li key={outlet.name}>{outletAddress(outlet)}</li>
            ))}
          </PolicyList>
          <PolicyContactButtons />
        </PolicySection>
      </PolicyArticle>
    </StoreShell>
  );
}
