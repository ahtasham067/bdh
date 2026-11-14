import { BRAND } from '@/lib/brand';
import { APP_NAME } from '@/lib/pwa';
import { STORE_CONTACT } from '@/lib/store-contact';

// The page the service worker (public/sw.js) shows when a page can't load: no connection. It is one
// self-contained HTML file (served by app/offline/route.ts and kept on the phone by the worker), so
// it needs nothing else from the network: inline styles, the logo drawn in SVG, the system font.
// Its colours are the storefront's pastel tokens (app/theme-pastel.css), by day and by night: a baby-blue
// page, a white card, navy text and a butter pill button.

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const STYLES = `
:root{color-scheme:light dark;--paper:#DCEBF7;--surface:#FFFFFF;--ink:#1E2A78;--ink-soft:#2F3B86;--line:#D3E2F2;--cta:#FFE9A8;--cta-hover:#FFDC78;--on-cta:#1E2A78;--brand-strong:#2D41A8;--shadow:0 12px 28px -14px rgb(30 42 120 / .28)}
@media (prefers-color-scheme:dark){:root{--paper:#141B40;--surface:#1D2552;--ink:#EEF1FF;--ink-soft:#CDD3F5;--line:#2C3670;--cta:#FFE08A;--cta-hover:#FFD45E;--brand-strong:#FFC0CC;--shadow:0 12px 28px -14px rgb(0 0 0 / .6)}}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{display:flex;min-height:100vh;min-height:100dvh;align-items:center;justify-content:center;padding:24px 16px;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:420px;padding:32px 24px;border-radius:28px;background:var(--surface);box-shadow:var(--shadow);text-align:center}
.logo{display:inline-flex;align-items:center;gap:10px;font-weight:800;font-size:17px;color:var(--ink)}
.logo svg{width:40px;height:40px;flex:none}
.signal{display:block;width:56px;height:56px;margin:28px auto 12px;color:var(--brand-strong)}
h1{margin:0 0 8px;font-size:24px;font-weight:900;line-height:1.25}
p{margin:0;color:var(--ink-soft)}
.retry{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:48px;margin-top:24px;border:0;border-radius:999px;background:var(--cta);color:var(--on-cta);font:inherit;font-weight:800;cursor:pointer}
.retry:hover{background:var(--cta-hover)}
.retry:focus-visible,a:focus-visible{outline:2px solid var(--brand-strong);outline-offset:2px}
.help{margin-top:28px;padding-top:20px;border-top:1px solid var(--line);font-size:15px}
.contact{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 20px;margin-top:6px}
.contact a{display:inline-flex;align-items:center;min-height:44px;color:var(--brand-strong);font-weight:700;text-decoration:none}
.contact a:hover{text-decoration:underline}
`;

const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#1E2A78"/><path fill="#FFFFFF" fill-rule="evenodd" d="M18 14H34C41 14 45 18 45 23.5C45 27 43.5 29.5 41 31C44.5 32.5 47 35.5 47 40C47 46 42.5 50 35 50H18ZM25.5 20.5V28.5H33C35.8 28.5 37.5 27 37.5 24.5C37.5 22 35.8 20.5 33 20.5ZM25.5 34.5V43.5H34C37.3 43.5 39.3 42 39.3 39C39.3 36 37.3 34.5 34 34.5Z"/></svg>`;

// A wifi sign, crossed out.
const NO_SIGNAL = `<svg class="signal" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.6a10 10 0 0 1 14 0"/><path d="M8.5 16.4a5 5 0 0 1 7 0"/><path d="M12 20h.01"/><path d="M3 3l18 18"/></svg>`;

/** The offline page's HTML. It loads the page again by itself when the connection is back. */
export function offlinePageHtml(): string {
  const phone = escapeHtml(STORE_CONTACT.phoneDisplay);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#2F4A9E">
<title>You're offline | ${escapeHtml(APP_NAME)}</title>
<link rel="icon" href="/icons/icon-192.png">
<style>${STYLES}</style>
</head>
<body>
<main>
<span class="logo">${LOGO}${BRAND.name}</span>
${NO_SIGNAL}
<h1>You’re offline</h1>
<p>Check your internet and try again.</p>
<button class="retry" type="button" onclick="location.reload()">Try again</button>
<div class="help">
<p>Need help with an order? Call or WhatsApp us:</p>
<div class="contact">
<a href="${escapeHtml(STORE_CONTACT.phoneHref)}">Call ${phone}</a>
<a href="${escapeHtml(STORE_CONTACT.whatsappUrl)}" rel="noopener noreferrer">WhatsApp</a>
</div>
</div>
</main>
<script>addEventListener('online', function () { location.reload(); });</script>
</body>
</html>
`;
}
