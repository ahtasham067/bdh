'use client';

import Link from 'next/link';
import { PageHead } from '@/components/ink/page-head';
import { PolicyArticle, PolicyContactButtons, PolicyList, policyLink, PolicySection } from '@/components/ink/policy';
import { StoreShell } from '@/components/ink/store-shell';
import { ACCOUNT_DELETE_PATH } from '@/lib/account-closing';
import { BRAND } from '@/lib/brand';
import { PRIVACY_POLICY_PATH } from '@/lib/privacy-policy';
import { APP_NAME } from '@/lib/pwa';
import { REFUND_DAYS, RETURN_POLICY_PATH, RETURN_WINDOW_DAYS } from '@/lib/return-policy';
import { SHIPPING_POLICY_PATH } from '@/lib/shipping-policy';
import { outletAddress, STORE_CONTACT, STORE_OUTLETS } from '@/lib/store-contact';
import { TERMS_UPDATED } from '@/lib/terms';

// The terms of buying from the shop online (lib/terms.ts): only what the site and the shop do.

/** The store's terms and conditions, for the website and the app. */
export default function TermsPage() {
  return (
    <StoreShell>
      <PageHead
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Terms & Conditions' }]}
        title="Terms & Conditions"
        lead="The terms of buying from us online: orders, prices, payment, delivery, cancelling and returns."
      />

      <PolicyArticle updated={TERMS_UPDATED}>
        <PolicySection title="Who we are">
          <p>
            {BRAND.name} is a shop in Sahiwal, Punjab, Pakistan, with three outlets. These terms apply when you shop on our website or in the {APP_NAME} app.
          </p>
          <PolicyList>
            {STORE_OUTLETS.map((outlet) => (
              <li key={outlet.name}>{outletAddress(outlet)}</li>
            ))}
          </PolicyList>
          <p>
            Phone and WhatsApp:{' '}
            <a href={STORE_CONTACT.phoneHref} className={policyLink}>
              {STORE_CONTACT.phoneDisplay}
            </a>
          </p>
          <p>
            Email:{' '}
            <a href={STORE_CONTACT.emailHref} className={`${policyLink} break-all`}>
              {STORE_CONTACT.email}
            </a>
          </p>
        </PolicySection>

        <PolicySection title="Using our website">
          <p>
            By using our website or placing an order, you agree to these terms. Please read them with our{' '}
            <Link href={SHIPPING_POLICY_PATH} className={policyLink}>
              Shipping policy
            </Link>
            ,{' '}
            <Link href={RETURN_POLICY_PATH} className={policyLink}>
              Return &amp; refund policy
            </Link>{' '}
            and{' '}
            <Link href={PRIVACY_POLICY_PATH} className={policyLink}>
              Privacy policy
            </Link>
            .
          </p>
          <p>
            You can order as a guest or with an account. Keep your password to yourself: orders placed from your account are treated as yours. You can close
            your account at any time on the{' '}
            <Link href={ACCOUNT_DELETE_PATH} className={policyLink}>
              Delete your account
            </Link>{' '}
            page.
          </p>
        </PolicySection>

        <PolicySection title="Products and prices">
          <PolicyList>
            <li>
              Prices are in Pakistani rupees (PKR). The checkout shows the delivery charge, worked out from your city and your order’s weight, before you order;
              pickup from our shop is free.
            </li>
            <li>Prices and stock can change. Your cart and the checkout check them again, and the total shown when you place your order is what you pay.</li>
            <li>The total is rounded to the nearest whole rupee, shown as its own line on your bill.</li>
            <li>Product photos show the product as closely as we can; colours on your screen may look slightly different.</li>
          </PolicyList>
        </PolicySection>

        <PolicySection title="Your order">
          <p>
            Placing an order asks us to sell you those items. We confirm it with a WhatsApp message or a phone call. We may decline or cancel an order, for
            example when an item is out of stock or we can’t reach you to confirm it. If you have already paid, we refund you in full.
          </p>
        </PolicySection>

        <PolicySection title="Payment">
          <PolicyList>
            <li>Cash on delivery: you pay when your order arrives.</li>
            <li>
              Online, where the checkout offers it: by bank card, bank account, Easypaisa or JazzCash, on the secure page of PayFast, our payment provider. We
              never see or keep your card, bank or wallet details. An order that isn’t paid by its deadline is cancelled.
            </li>
          </PolicyList>
        </PolicySection>

        <PolicySection title="Delivery">
          <p>
            We deliver anywhere in Pakistan by courier, or you can pick up your order from our shop in Sahiwal. Where we deliver, how fast, and the delivery
            charges are in our{' '}
            <Link href={SHIPPING_POLICY_PATH} className={policyLink}>
              Shipping policy
            </Link>
            .
          </p>
        </PolicySection>

        <PolicySection title="Cancelling an order">
          <p>
            To cancel, message or call us on {STORE_CONTACT.phoneDisplay} before your order is on its way. When we send you our WhatsApp confirmation, you can
            also tap Cancel and we will call you. An order paid online and cancelled before delivery is refunded the way you paid, within {REFUND_DAYS} working
            days.
          </p>
        </PolicySection>

        <PolicySection title="Returns and refunds">
          <p>
            Unused items in their original packaging can be returned within {RETURN_WINDOW_DAYS} days, for an exchange or a refund the way you paid, within{' '}
            {REFUND_DAYS} working days. The details are in our{' '}
            <Link href={RETURN_POLICY_PATH} className={policyLink}>
              Return &amp; refund policy
            </Link>
            .
          </p>
        </PolicySection>

        <PolicySection title="Our responsibility">
          <p>
            We take care to describe our products correctly and to deliver on time. We are not responsible for delays caused by events beyond our control, such
            as bad weather, strikes or closed roads. As far as the law allows, our responsibility for an order is limited to the amount paid for it.
          </p>
        </PolicySection>

        <PolicySection title="Governing law">
          <p>These terms are governed by the laws of Pakistan.</p>
        </PolicySection>

        <PolicySection title="Changes to these terms">
          <p>When we change these terms, we update this page and the date at the top. The terms on the day you placed an order apply to that order.</p>
        </PolicySection>

        <PolicySection title="Contact us">
          <p>For any question about these terms or your order, call, WhatsApp or email us, or visit one of our outlets.</p>
          <PolicyContactButtons />
        </PolicySection>
      </PolicyArticle>
    </StoreShell>
  );
}
