import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { orderCutoffMinutes, storeSettings } from '@/lib/server/storefront';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema } from '@/lib/seo-schema';
import { SHIPPING_POLICY_PATH, shippingPolicySections } from '@/lib/shipping-policy';
import ShippingPolicyPage from './client';

// Rendered per request: the policy quotes the delivery rule, urgent delivery, minimum order and order
// cutoff the admin sets (the backend runs in process, so Next can't tell this page is dynamic).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = generateMetadata(pageSEO.shippingPolicy());

export default async function Page() {
  const [settings, leadMinutes] = await Promise.all([storeSettings(), orderCutoffMinutes()]);
  return (
    <>
      <JsonLd
        schema={breadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Shipping & Delivery Policy', path: SHIPPING_POLICY_PATH },
        ])}
      />
      <ShippingPolicyPage sections={shippingPolicySections({ settings, leadMinutes })} />
    </>
  );
}
