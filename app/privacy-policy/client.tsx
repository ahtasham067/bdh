'use client';

import Link from 'next/link';
import { PageHead } from '@/components/ink/page-head';
import { PolicyArticle, PolicyContactButtons, PolicyList as List, policyLink, PolicySection as Section, policyStrong as strong } from '@/components/ink/policy';
import { StoreShell } from '@/components/ink/store-shell';
import { ACCOUNT_DELETE_PATH } from '@/lib/account-closing';
import { PRIVACY_POLICY_UPDATED } from '@/lib/privacy-policy';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { outletAddress, STORE_CONTACT, STORE_OUTLETS } from '@/lib/store-contact';
import { BRAND } from '@/lib/brand';
import { APP_NAME } from '@/lib/pwa';

// What the site and the app actually collect and share (lib/privacy-policy.ts): nothing here beyond it.

/** The store's privacy policy, for the website and the installable app. */
export default function PrivacyPolicyPage() {
  return (
    <StoreShell>
      <PageHead
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Privacy Policy' }]}
        title="Privacy Policy"
        lead="What we collect when you shop with us online, why we need it, and who else sees it. We never sell your details."
      />

      <PolicyArticle updated={PRIVACY_POLICY_UPDATED}>
        <Section title="Who we are">
          <p>
            {BRAND.name}, a shop in Sahiwal, Punjab, Pakistan, with three outlets. This policy covers our website (which you can also install from your browser)
            and our {APP_NAME} app for Android and iPhone, from Google Play and the App Store.
          </p>
          <List>
            {STORE_OUTLETS.map((outlet) => (
              <li key={outlet.name}>{outletAddress(outlet)}</li>
            ))}
          </List>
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
        </Section>

        <Section title="What you give us">
          <List>
            <li>
              <span className={strong}>When you create an account:</span> your name, email address, phone number, address and a password. The password is stored
              only in a scrambled form that nobody, including us, can read.
            </li>
            <li>
              <span className={strong}>When you place an order</span>, with an account or as a guest: your name, phone number and, if you give it, your email
              address; whether we deliver it or you pick it up from our shop; for a delivery, your city and address; the products you order and any note you add
              for us. The delivery charge is worked out from your city and the weight of your order.
            </li>
            <li>
              <span className={strong}>When you pay online:</span> the way you chose (card or bank account, Easypaisa or JazzCash), whether and when the payment
              went through, and PayFast’s reference for it. Never your card number, security code, bank login or wallet PIN: you enter those on PayFast’s page,
              not ours.
            </li>
            <li>
              <span className={strong}>Saved addresses</span>, only if you tick “Save this address to my account” at checkout: the name you give it, the address
              and its city, kept with your account until you remove them (at most five). We never ask for your location.
            </li>
            <li>
              <span className={strong}>When you use the contact form:</span> your name, email address, subject and message.
            </li>
            <li>
              <span className={strong}>When you call or message us on WhatsApp:</span> what you tell us there.
            </li>
          </List>
          <p>When you pay cash on delivery or at pickup, we never ask for card or bank details.</p>
        </Section>

        <Section title="What we collect automatically">
          <List>
            <li>
              <span className={strong}>Visits and page speed:</span> Vercel Analytics and Speed Insights count the pages visited and how fast they load, without
              cookies and without identifying you.
            </li>
            <li>
              <span className={strong}>Meta Pixel:</span> to measure our ads on Facebook and Instagram, Meta’s pixel records the pages of our website you view
              and what you do there (viewing or searching for products, adding to the cart, starting checkout, placing an order, contacting us). Meta may set
              its cookies (_fbp, _fbc). When you place an order on our website, our server also tells Meta about the order (its value and products), with your
              email address and phone number in a one-way scrambled form (hashed), your IP address and your browser type, so Meta can match the order to an ad.
              Orders placed in our app from Google Play or the App Store are not reported to Meta for its ads, and the app itself has no ads, advertising ID or
              analytics. When the app opens a page of our website in your phone’s browser (help, order tracking, this policy), that page is our website, and the
              pixel runs there as on any visit.
            </li>
            <li>
              <span className={strong}>Security:</span> to stop password guessing and spam, we count recent attempts to log in, register, order or send a
              message, by IP address or account. These counters hold the address only in a scrambled form, and are deleted after about a day.
            </li>
            <li>
              <span className={strong}>Safe retries:</span> when our app places an order or starts an online payment, we keep our answer for about a day, so
              that trying again after a lost connection gives the same order instead of a second one. A guest’s order link in it is kept only in encrypted form.
            </li>
            <li>
              <span className={strong}>Crash reports:</span> when our app or our server runs into an error, Sentry, our error-reporting service, receives a
              report of what went wrong: the screen or page and, from the app, its version and the kind of phone. Email addresses, phone numbers, passwords and
              login tokens are removed from it, and so is what the request carried (its contents, headers and query). A report from the app can carry a random
              number that Sentry gives that installation of the app, never your name or customer number. The app also tells Sentry each time it is used whether
              it crashed, so we can count how often it does, and sends timing data for about 1 in 10 uses, to find what is slow. Our server’s reports never
              carry your IP address, and Sentry is set not to store the app’s.
            </li>
            <li>
              <span className={strong}>Order notifications in our app:</span> if you allow notifications, the app sends us its notification address (a push
              token), the kind of phone (Android or iPhone) and the app’s version, linked to your account when you are logged in, or to the guest orders placed
              on that phone. We use them only to tell you about your orders (placed, confirmed, on the way, delivered, the delivery charge); a notification
              holds only the order number and amounts. We remove the token when you log out, turn notifications off in the app, close your account, or when the
              app is no longer on the phone.
            </li>
          </List>
        </Section>

        <Section title="Kept only on your device">
          <p>
            Your cart, wishlist, login session, your details from your last guest order (so you don’t type them again, your city included), an order you are
            paying for online (its number and items, until it is paid or cancelled), and your choices of light or dark look and of card or list view are kept in
            your browser or the app on your phone. They don’t reach us until you place an order. Logging out ends your session, “Clear saved details” at
            checkout forgets your guest details, and clearing the site’s data removes all of them.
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
              <span className={strong}>Our delivery rider:</span> your name, phone number, address and city, order and note, sent on WhatsApp, so they can
              deliver.
            </li>
            <li>
              <span className={strong}>Our courier, when we send your order by courier (Leopards Courier):</span> your name, phone number, email address,
              address and city, the order number, the cash to collect and any delivery note, so they can deliver it; they tell us where the parcel is, which we
              show you with your order and on our tracking page (to anyone with the tracking number, or the order number and your phone number: only the
              parcel&apos;s progress, its city and dates, never your name, address or phone number).
            </li>
            <li>
              <span className={strong}>The services that run the shop for us:</span> Supabase (our database and logins, on servers in Mumbai), Vercel (website
              hosting), Resend (password reset emails, and contact form messages to us), Google (the map of our shop on the contact page loads from Google,
              which receives your IP address and browser details as with any Google map), Meta (as above), Expo with Google (Firebase Cloud Messaging) or Apple
              (the push token and the notification’s text, to deliver our app’s order notifications), Sentry (error reports, as above) and, when we confirm
              orders on WhatsApp, Meta’s WhatsApp (your phone number, name, order number and total, so we can send you the confirmation message, and your
              Confirm reply; then your name, order number and the parcel&apos;s tracking number once it is with the courier). When you pay online, PayFast (our
              payment provider) receives the order number, the amount, and your email address and phone number, and you enter your card, bank or wallet details
              on PayFast’s own page: we never see or keep them; PayFast tells us only whether the payment went through, its reference and the way you paid.
              Cloudinary stores our product photos and receives none of your details.
            </li>
            <li>Anyone the law requires us to give them to.</li>
          </List>
          <p>We don’t sell or rent your details to anyone.</p>
        </Section>

        <Section title="How long we keep them">
          <p>
            Your account details stay while you have an account. Orders stay in our records for our accounts and for returns (see our{' '}
            <Link href={RETURN_POLICY_PATH} className={policyLink}>
              return policy
            </Link>
            ). Contact messages stay as long as we need them to help you.
          </p>
          <p>
            When you close your account, its email address and phone number are removed from it at once. Your name, saved addresses and orders, with the details
            you gave with each order, stay in our records.
          </p>
        </Section>

        <Section title="Your choices">
          <List>
            <li>
              Close your account yourself, on our{' '}
              <Link href={ACCOUNT_DELETE_PATH} className={policyLink}>
                account deletion page
              </Link>{' '}
              or in our app (Account, then Delete account), with your email address or phone number and your password. It is closed at once: you can no longer
              log in, and notifications stop. Your email address and phone number are removed from it, so you can use them again for a new account. Your name,
              saved addresses and orders, with the details you gave with each order, stay in our records. A closed account can’t be opened again.
            </li>
            <li>Ask us what we hold about you, or to correct it.</li>
            <li>Change your password from your account, or reset it from the login page.</li>
            <li>Turn our app’s order notifications off, in the app or in your phone’s settings.</li>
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
          <p>
            For any question about your details, call or WhatsApp us on {STORE_CONTACT.phoneDisplay}, email {STORE_CONTACT.email}, or visit our shop.
          </p>
          <PolicyContactButtons />
        </Section>
      </PolicyArticle>
    </StoreShell>
  );
}
