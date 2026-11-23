'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { inkButton } from '@/components/ink/button';
import { PhoneIcon, WhatsAppIcon } from '@/components/ink/icons';
import { PageHead, sectionHeading } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import { ACCOUNT_DELETE_PATH } from '@/lib/account-closing';
import { PRIVACY_POLICY_UPDATED } from '@/lib/privacy-policy';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { STORE_CONTACT } from '@/lib/store-contact';
import { BRAND } from '@/lib/brand';
import { APP_NAME } from '@/lib/pwa';

// What the site and the app actually collect and share (lib/privacy-policy.ts): nothing here beyond it.

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className={sectionHeading}>{title}</h2>
      <div className="flex flex-col gap-3 text-[15px] leading-[1.6] text-ink-soft sm:text-[16px]">{children}</div>
    </section>
  );
}

function List({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 pl-5 marker:text-brand-strong">{children}</ul>;
}

const strong = 'font-semibold text-ink';

/** The store's privacy policy, for the website and the installable app. */
export default function PrivacyPolicyPage() {
  return (
    <StoreShell>
      <PageHead
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Privacy Policy' }]}
        title="Privacy Policy"
        lead="What we collect when you shop with us online, why we need it, and who else sees it. We never sell your details."
      />

      <div className="ink-container pb-20 pt-10">
        <article className="mx-auto flex w-full max-w-[860px] flex-col gap-10 rounded-panel bg-surface px-5 py-8 shadow-(--shadow-card) sm:px-10 sm:py-10">
          <p className="text-[14px] text-ink-muted">Last updated: {PRIVACY_POLICY_UPDATED}</p>

          <Section title="Who we are">
            <p>
              {BRAND.name}, {STORE_CONTACT.shortAddress}, Pakistan. This policy covers our website and the {APP_NAME} app for Android, which shows the same
              website.
            </p>
          </Section>

          <Section title="What you give us">
            <List>
              <li>
                <span className={strong}>When you create an account:</span> your name, email address, phone number, address and a password. The password is
                stored only in a scrambled form that nobody, including us, can read.
              </li>
              <li>
                <span className={strong}>When you place an order</span>, with an account or as a guest: your name, phone number, delivery address and, if you
                give it, your email address; the products you order, normal or urgent delivery, the delivery time you choose for urgent delivery and any note
                you add for us. When the delivery charge depends on where you are, also the delivery pin you place on the map, the area you pick in the place
                search, whether it is within the city, and the road distance to it.
              </li>
              <li>
                <span className={strong}>When you pay online:</span> the way you chose (card or bank account, Easypaisa or JazzCash), whether and when the
                payment went through, and PayFast’s reference for it. Never your card number, security code, bank login or wallet PIN: you enter those on
                PayFast’s page, not ours.
              </li>
              <li>
                <span className={strong}>Saved addresses</span>, only if you tick “Save this address to my account” at checkout: the name you give it, the
                address, the area and the pin, kept with your account until you remove them (at most five).
              </li>
              <li>
                <span className={strong}>Your location</span>, only if you tap “Use my current location” to place the delivery pin. Your phone or browser asks
                your permission first. We don’t follow your location at any other time, and you can always place the pin on the map yourself.
              </li>
              <li>
                <span className={strong}>When you use the contact form:</span> your name, email address, subject and message.
              </li>
              <li>
                <span className={strong}>When you call or message us on WhatsApp:</span> what you tell us there.
              </li>
            </List>
            <p>We only take cash on delivery, so we never ask for card or bank details.</p>
          </Section>

          <Section title="What we collect automatically">
            <List>
              <li>
                <span className={strong}>Visits and page speed:</span> Vercel Analytics and Speed Insights count the pages visited and how fast they load,
                without cookies and without identifying you.
              </li>
              <li>
                <span className={strong}>Meta Pixel:</span> to measure our ads on Facebook and Instagram, Meta’s pixel records the shop pages you view and what
                you do there (viewing or searching for products, adding to the cart, starting checkout, placing an order, contacting us). Meta may set its
                cookies (_fbp, _fbc). When you place an order, our server also tells Meta about the order (its value and products), with your email address and
                phone number in a one-way scrambled form (hashed), your IP address and your browser type, so Meta can match the order to an ad.
              </li>
              <li>
                <span className={strong}>Security:</span> to stop password guessing and spam, we count recent attempts to log in, register, order or send a
                message, by IP address or account. These counters hold the address only in a scrambled form, and are deleted after about a day.
              </li>
              <li>
                <span className={strong}>Safe retries:</span> when our app places an order or starts an online payment, we keep our answer for about a day, so
                that trying again after a lost connection gives the same order instead of a second one. A guest’s order link in it is kept only in encrypted
                form.
              </li>
            </List>
          </Section>

          <Section title="Kept only on your device">
            <p>
              Your cart, wishlist, login session, your details from your last guest order (so you don’t type them again), your last delivery pin, and your
              choices of light or dark look and of card or list view are kept in your browser or the app on your phone. They don’t reach us until you place an
              order. Logging out ends your session, “Clear saved details” at checkout forgets your guest details, and clearing the site’s data removes all of
              them.
            </p>
          </Section>

          <Section title="How we use your details">
            <List>
              <li>To prepare and deliver your order, and to call or message you about it.</li>
              <li>To run your account, and to email you a link when you ask to reset your password.</li>
              <li>To answer your messages.</li>
              <li>To keep the shop safe from misuse.</li>
              <li>To see which of our ads bring customers to the shop.</li>
            </List>
          </Section>

          <Section title="Who else sees them">
            <List>
              <li>
                <span className={strong}>Our delivery rider:</span> your name, phone number, address, delivery pin, order and note, sent on WhatsApp, so they
                can deliver.
              </li>
              <li>
                <span className={strong}>Our courier, when we send your order by courier (Leopards Courier):</span> your name, phone number, email address,
                address and city, the order number, the cash to collect and any delivery note, so they can deliver it; they tell us where the parcel is, which
                we show you with your order.
              </li>
              <li>
                <span className={strong}>The services that run the shop for us:</span> Supabase (our database and logins, on servers in Mumbai), Vercel (website
                hosting), Resend (password reset emails, and contact form messages to us), Google Maps Platform (the maps you see load from Google, which
                receives your IP address and browser details as with any Google map; the words you type in the place search and the place you pick, to suggest
                places and find them on the map; and the coordinates of the shop and your delivery pin, to work out the road distance), Meta (as above) and,
                when we confirm orders on WhatsApp, Meta’s WhatsApp (your phone number, name, order number and total, so we can send you the confirmation
                message, and your Confirm or Cancel reply). When you pay online, PayFast (our payment provider) receives the order number, the amount, and your
                email address and phone number, and you enter your card, bank or wallet details on PayFast’s own page: we never see or keep them; PayFast tells
                us only whether the payment went through, its reference and the way you paid. Cloudinary stores our product photos and receives none of your
                details.
              </li>
              <li>Anyone the law requires us to give them to.</li>
            </List>
            <p>We don’t sell or rent your details to anyone.</p>
          </Section>

          <Section title="How long we keep them">
            <p>
              Your account details stay while you have an account. Orders stay in our records for our accounts and for returns (see our{' '}
              <Link href={RETURN_POLICY_PATH} className="font-semibold text-brand-strong underline">
                return policy
              </Link>
              ). Contact messages stay as long as we need them to help you.
            </p>
            <p>
              When you close your account, its email address and phone number are removed from it at once. Your name, saved addresses and orders, with the
              details you gave with each order, stay in our records.
            </p>
          </Section>

          <Section title="Your choices">
            <List>
              <li>
                Close your account yourself, on our{' '}
                <Link href={ACCOUNT_DELETE_PATH} className="font-semibold text-brand-strong underline">
                  account deletion page
                </Link>{' '}
                or in our app (Account, then Delete account), with your email address or phone number and your password. It is closed at once: you can no longer
                log in, and notifications stop. Your email address and phone number are removed from it, so you can use them again for a new account. Your name,
                saved addresses and orders, with the details you gave with each order, stay in our records. A closed account can’t be opened again.
              </li>
              <li>Ask us what we hold about you, or to correct it.</li>
              <li>Change your password from your account, or reset it from the login page.</li>
              <li>Say no to location access: you can place the delivery pin yourself.</li>
              <li>Block or limit Meta’s cookies in your browser settings, and your ad choices in your Facebook settings.</li>
            </List>
          </Section>

          <Section title="Children">
            <p>
              Our shop is meant for adults buying for themselves or their families. We don’t knowingly collect details from children under 13. If you think a
              child has given us their details, contact us and we will delete them.
            </p>
          </Section>

          <Section title="Changes to this policy">
            <p>When we change what we collect or who we share it with, we update this page and the date at the top.</p>
          </Section>

          <Section title="Contact us">
            <p>For any question about your details, call or WhatsApp us on {STORE_CONTACT.phoneDisplay}, or visit our shop.</p>
            <div className="flex flex-wrap gap-3">
              <a
                href={STORE_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={inkButton({ tone: 'solid', size: 'lg', className: 'max-sm:basis-full' })}
              >
                <WhatsAppIcon size={19} />
                Message us on WhatsApp
              </a>
              <a href={STORE_CONTACT.phoneHref} className={inkButton({ tone: 'outline', size: 'lg', className: 'max-sm:basis-full' })}>
                <PhoneIcon size={18} />
                {STORE_CONTACT.phoneDisplay}
              </a>
            </div>
          </Section>
        </article>
      </div>
    </StoreShell>
  );
}
