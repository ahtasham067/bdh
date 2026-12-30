import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { BRAND } from '@/lib/brand';
import { APP_BACKGROUND_COLOR, APP_NAME, APP_SCHEME, APP_THEME_COLOR } from '@/lib/pwa';
import { supabaseAdmin } from '@/lib/server/supabase';
import type { HostedPaymentForm, PaymentProvider } from './types';

// Online payment in the mobile app (docs/PAYMENTS.md, "The mobile app"). PayFast's hosted page opens from a
// form the browser posts, but the app's in-app browser can only open an address. So the app gets a link:
//   /payment/open?s=<sealed form>   posts that form to PayFast (app/payment/open/route.ts)
//   /payment/app/<result>           PayFast sends the customer back here; it opens the app again
//                                   (app/payment/app/[result]/route.ts)
// Both are plain pages of their own: no session, no Meta Pixel, nothing kept, never indexed. Neither says
// whether an order is paid: the app asks POST /api/payments/status.

/** Where the app opens PayFast's page, and where PayFast sends the app's customers back. */
export const APP_PAYMENT_OPEN_PATH = '/payment/open';
export const APP_PAYMENT_RETURN_PATH = '/payment/app';

/** How long a link opens PayFast's page. The app opens it at once; an old one from the browser's history doesn't. */
export const LINK_MINUTES = 10;

const LINK_DATA = Buffer.from('bdh app payment link');

/** What a link needs of the provider: its key, and the one origin the form may go to. */
type LinkProvider = Pick<PaymentProvider, 'linkKey' | 'formOrigin'>;

/**
 * PayFast's form as the `s` of a link (`v1.<iv>.<ciphertext>.<tag>`, base64url): encrypted, because it
 * carries the customer's email and phone and PayFast's one-time token, and signed (AES-256-GCM), so nobody
 * can make this site post a form of their own.
 */
export function sealForm(form: HostedPaymentForm, provider: LinkProvider, now = Date.now()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', provider.linkKey(), iv, { authTagLength: 16 });
  cipher.setAAD(LINK_DATA);
  const text = JSON.stringify({ action: form.action, fields: form.fields, until: now + LINK_MINUTES * 60_000 });
  const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), sealed.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
}

/** The form back; null when it was altered, sealed with another key, is too old, or isn't for the provider. */
export function openForm(sealed: string | null, provider: LinkProvider, now = Date.now()): HostedPaymentForm | null {
  const [version, iv, body, tag, ...rest] = (sealed ?? '').split('.');
  if (version !== 'v1' || !iv || !body || !tag || rest.length > 0) return null;
  try {
    const nonce = Buffer.from(iv, 'base64url');
    const check = Buffer.from(tag, 'base64url');
    if (nonce.length !== 12 || check.length !== 16) return null;
    const decipher = createDecipheriv('aes-256-gcm', provider.linkKey(), nonce, { authTagLength: 16 });
    decipher.setAAD(LINK_DATA);
    decipher.setAuthTag(check);
    const text = Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
    const { action, fields, until } = JSON.parse(text) as HostedPaymentForm & { until: number };
    return until > now && new URL(action).origin === provider.formOrigin ? { action, fields } : null;
  } catch {
    return null;
  }
}

// --- Orders from the app -------------------------------------------------------------------------
// Meta hears nothing of the app's orders (docs/APP/DATA_AND_SECURITY.md "Privacy"). A paid order's Purchase
// is sent from PayFast's notice, which carries nothing of the app, so the payment log says which orders are
// the app's: `payment_events.detail`.

export const FROM_APP = 'app';

/** Marks an order the app placed to be paid online. A failure is logged, never thrown: the order is placed. */
export async function recordAppOrder(orderId: string): Promise<void> {
  try {
    const { error } = await supabaseAdmin()
      .from('payment_events')
      .insert({ order_id: Number(orderId), source: 'start', outcome: 'placed', detail: FROM_APP });
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error(`[payments] order ${orderId} could not be marked as the app's:`, error);
  }
}

/** Whether the app placed the order or started one of its payments. */
export async function isAppOrder(orderId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin().from('payment_events').select('id').eq('order_id', Number(orderId)).eq('detail', FROM_APP).limit(1);
  if (error) throw new Error(`[payments] order ${orderId}'s origin could not be read: ${error.message}`);
  return data.length > 0;
}

// --- The pages -----------------------------------------------------------------------------------

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// The storefront's pastel colours (app/theme-pastel.css), as on the offline page (lib/offline-page.ts).
const STYLES = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{display:flex;min-height:100vh;min-height:100dvh;margin:0;align-items:center;justify-content:center;padding:24px 16px;background:${APP_BACKGROUND_COLOR};color:#1E2A78;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{width:100%;max-width:420px;padding:32px 24px;border-radius:28px;background:#FFFFFF;text-align:center}
h1{margin:0 0 8px;font-size:24px;font-weight:900;line-height:1.25}
p{margin:0;color:#2F3B86}
.button{display:flex;width:100%;min-height:48px;margin-top:24px;align-items:center;justify-content:center;border:0;border-radius:999px;background:#FFE9A8;color:#1E2A78;font:inherit;font-weight:800;text-decoration:none;cursor:pointer}
.button:focus-visible{outline:2px solid #2D41A8;outline-offset:2px}
`;

function page(status: number, title: string, body: string, script = ''): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="${APP_THEME_COLOR}">
<title>${escapeHtml(title)} | ${escapeHtml(BRAND.name)}</title>
<style>${STYLES}</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
${body}
</main>${script && `\n<script>${script}</script>`}
</body>
</html>
`;
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
  });
}

/** `bdh://payment/123`: the order's payment in the app. Without an order, the payment the app was waiting for. */
export const appPaymentLink = (orderId: string | null) => `${APP_SCHEME}://payment${orderId && /^\d{1,18}$/.test(orderId) ? `/${orderId}` : ''}`;

const backToApp = (orderId: string | null) => `<a class="button" href="${appPaymentLink(orderId)}">Back to the ${escapeHtml(APP_NAME)} app</a>`;

/** Posts the form to PayFast by itself, once: the browser's Back from PayFast's page shows the button instead. */
export function openingPage(form: HostedPaymentForm): Response {
  const inputs = Object.entries(form.fields).map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`);
  return page(
    200,
    'Opening PayFast…',
    `<p>You pay on PayFast’s own secure page. If it doesn’t open, tap the button.</p>
<form method="post" action="${escapeHtml(form.action)}">
${inputs.join('\n')}
<button class="button" type="submit">Continue to PayFast</button>
</form>`,
    `if(history.state!=='opened'){history.replaceState('opened','');document.forms[0].submit()}`,
  );
}

/** A link that is too old, altered, or made before online payment was switched off. */
export function expiredLinkPage(): Response {
  return page(
    410,
    'This payment link has expired',
    `<p>Nothing was charged. Go back to the ${escapeHtml(APP_NAME)} app and pay from your order.</p>\n${backToApp(null)}`,
  );
}

/**
 * PayFast's customer, back: opens the app at the order's payment. PayFast's fields leave the address first
 * (the in-app browser shares the phone's browser history). Browsers may ask for a tap before they open an
 * app, hence the button.
 */
export function returnPage(orderId: string | null): Response {
  return page(
    200,
    `Back to the ${APP_NAME} app`,
    `<p>Your order in the app shows whether the payment went through. If the app doesn’t open, tap the button.</p>\n${backToApp(orderId)}`,
    `history.replaceState(null,'',location.pathname);location.replace(${JSON.stringify(appPaymentLink(orderId))})`,
  );
}
