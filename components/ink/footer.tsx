import Link from 'next/link';
import { PinIcon, StarIcon } from '@/components/ink/icons';
import { StoreLogo } from '@/components/ink/logo';
import { BRAND, SITE_CREDIT } from '@/lib/brand';
import { outletAddress, STORE_CONTACT, STORE_OUTLETS } from '@/lib/store-contact';
import { BRANDS_PATH } from '@/lib/brands';
import { CATEGORIES_PATH, categoryPath } from '@/lib/categories';
import { FAQ_PATH } from '@/lib/faq';
import { ORDER_TUTORIAL_PATH } from '@/lib/order-tutorial';
import { TRACK_PATH } from '@/lib/tracking-stages';
import { PRIVACY_POLICY_PATH } from '@/lib/privacy-policy';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { SHIPPING_POLICY_PATH } from '@/lib/shipping-policy';
import { TERMS_PATH } from '@/lib/terms';

// 44px rows on touch screens (below 1024px, and a tablet held sideways), the links' usual spacing
// with a mouse on wide ones.
const link =
  'inline-flex items-center text-on-deep-muted no-underline transition-colors hover:text-white hover:underline max-lg:min-h-11 pointer-coarse:min-h-11';
const linkColumn = 'flex flex-col gap-2.5 max-lg:gap-0 pointer-coarse:gap-0';
const title = 'mb-1.5 font-display text-[15px] font-semibold text-on-deep';
// The credit's links: underlined in the line of text, 44px tall on touch screens.
const creditLink =
  'inline-flex items-center font-bold text-on-deep underline underline-offset-2 transition-colors hover:text-white max-lg:min-h-11 pointer-coarse:min-h-11';

/**
 * Emerald & Mint site footer (DESIGN.md §7 "Footer"). `categories` fills the Shop column (up to
 * three), so the footer needs no request of its own. Under the columns, "Our locations": each branch
 * (STORE_OUTLETS, lib/store-contact.ts) with its pin on Google Maps, in a new tab.
 */
export function InkFooter({ categories = [] }: { categories?: string[] }) {
  return (
    // The pastel skin rounds its top corners.
    <footer className="mt-12 bg-brand-deep text-[15px] text-on-deep-muted pastel:rounded-t-[40px] pastel:max-md:rounded-t-[28px]">
      <div className="ink-container">
        <div className="grid grid-cols-2 gap-x-5 gap-y-7 pb-6 pt-9 lg:grid-cols-[2fr_1fr_1fr_1.2fr] lg:gap-10 lg:pb-8 lg:pt-12">
          <div className="col-span-2 flex flex-col gap-4 lg:col-span-1">
            <StoreLogo tone="deep" />
            <p className="max-w-[360px] leading-[1.6]">
              Toys, school, office and art supplies and everyday essentials from your neighbourhood store in Sahiwal. Order online or on WhatsApp.
            </p>
            <ul className="flex flex-wrap gap-2 text-[13px]">
              {['Cash on delivery', 'Home delivery', 'WhatsApp orders'].map((chip) => (
                <li key={chip} className="rounded-[6px] border border-white/25 px-2.5 py-1.5 pastel:rounded-full pastel:px-3">
                  {chip}
                </li>
              ))}
            </ul>
          </div>

          <nav aria-label="Shop" className={linkColumn}>
            <h3 className={title}>Shop</h3>
            <Link href="/products" className={link}>
              All products
            </Link>
            <Link href={CATEGORIES_PATH} className={link}>
              All categories
            </Link>
            <Link href={BRANDS_PATH} className={link}>
              Brands
            </Link>
            {categories.slice(0, 3).map((name) => (
              <Link key={name} href={categoryPath(name)} className={link}>
                {name}
              </Link>
            ))}
          </nav>

          <nav aria-label="Help" className={linkColumn}>
            <h3 className={title}>Help</h3>
            <Link href={ORDER_TUTORIAL_PATH} className={link}>
              How to order
            </Link>
            <Link href={TRACK_PATH} className={link}>
              Track your order
            </Link>
            <Link href={FAQ_PATH} className={link}>
              FAQ
            </Link>
            <Link href={SHIPPING_POLICY_PATH} className={link}>
              Shipping policy
            </Link>
            <Link href={RETURN_POLICY_PATH} className={link}>
              Return &amp; refund policy
            </Link>
            <Link href={PRIVACY_POLICY_PATH} className={link}>
              Privacy policy
            </Link>
            <Link href={TERMS_PATH} className={link}>
              Terms &amp; conditions
            </Link>
            <Link href="/contact" className={link}>
              Contact
            </Link>
          </nav>

          <div className={`col-span-2 lg:col-span-1 ${linkColumn}`}>
            <h3 className={title}>Contact</h3>
            <a href={STORE_CONTACT.phoneHref} className={link}>
              {STORE_CONTACT.phoneDisplay}
            </a>
            <a href={STORE_CONTACT.whatsappUrl} target="_blank" rel="noopener noreferrer" className={link}>
              Chat on WhatsApp
            </a>
            <a href={STORE_CONTACT.emailHref} className={`${link} break-all`}>
              {STORE_CONTACT.email}
            </a>
            <a href={STORE_CONTACT.directionsUrl} target="_blank" rel="noopener noreferrer" className={link}>
              Get directions
            </a>
            <a
              href={STORE_CONTACT.reviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex h-11 items-center gap-2 self-start rounded-[8px] bg-white px-3.5 text-[14px] font-bold text-brand-deep no-underline outline-white transition-colors hover:bg-highlight-bright focus-visible:outline-2 focus-visible:outline-offset-2 pastel:rounded-full pastel:px-5"
            >
              <StarIcon size={18} />
              Rate us on Google
            </a>
          </div>
        </div>

        {/* One under another on phones, three across from 640: each branch's full address (the shop's
            name first), then its pin. The links' names say which branch: "Open in Google Maps: Urdu Bazar". */}
        <div className={`border-t border-white/[0.18] pb-6 pt-5 lg:pb-7 lg:pt-6 ${linkColumn}`}>
          <h3 id="footer-locations" className={title}>
            Our locations
          </h3>
          <ul aria-labelledby="footer-locations" className="grid gap-x-5 gap-y-3 sm:grid-cols-3 lg:gap-x-10">
            {STORE_OUTLETS.map((outlet) => (
              <li key={outlet.name} className="flex items-start gap-2.5">
                <PinIcon size={18} className="mt-px shrink-0 text-on-deep" />
                <div className="flex min-w-0 flex-col">
                  <span className="font-semibold text-on-deep">{outlet.area}</span>
                  <address className="not-italic leading-[1.5]">{outletAddress(outlet)}</address>
                  <a href={outlet.mapsUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open in Google Maps: ${outlet.area}`} className={link}>
                    Open in Google Maps
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex justify-between gap-1.5 border-t border-white/[0.18] pb-4 pt-[18px] text-[13px] max-md:flex-col">
          <span>
            © {new Date().getFullYear()} {BRAND.name}
          </span>
          <span>Sahiwal, Pakistan</span>
        </div>

        {/* The developer's credit, at the very bottom of every page. */}
        <p className="border-t border-white/[0.12] pb-6 pt-3.5 text-center text-[13px] leading-[1.6]">
          This website is built by{' '}
          <a href={SITE_CREDIT.url} target="_blank" rel="noopener" className={creditLink}>
            {SITE_CREDIT.name}
          </a>
          <span aria-hidden="true"> · </span>
          <a href={SITE_CREDIT.phoneHref} className={creditLink} aria-label={`Call ${SITE_CREDIT.name} on ${SITE_CREDIT.phoneDisplay}`}>
            {SITE_CREDIT.phoneDisplay}
          </a>
        </p>
      </div>
    </footer>
  );
}
