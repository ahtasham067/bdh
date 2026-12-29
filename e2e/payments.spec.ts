import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { ACCOUNTS, adminToken, chooseCity, fitsWidth, flatRateCard, loginAdmin, loginCustomer, resetData } from './support';

// Online payment through PayFast's hosted page (docs/PAYMENTS.md), against the test stack's PayFast
// sandbox mock (scripts/parity/lib/mock-payfast.ts): each way to pay, declines, cancels, retries, the
// deadline, and the security rules (an order is paid only once PayFast's status API confirms the full
// amount; forged, tampered and replayed notices change nothing; nobody pays or reads another's order).
test.describe.configure({ mode: 'serial' });
// Delivery at a flat ₨89 (as before courier delivery): the bills below are built on it.
test.beforeAll(async () => {
  await resetData();
  await flatRateCard(89);
});
test.afterAll(resetData);

const PAYFAST = process.env.E2E_PAYFAST_URL ?? 'http://127.0.0.1:4014';
const CONTROL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';
// The mock's fake keys (scripts/parity/lib/mock-payfast.ts): never a real merchant's.
const MOCK_KEY = 'payfast-parity-secured-key';
const MOCK_MERCHANT = '9999';
const hash = (basket: string, code: string) => createHash('sha256').update(`${basket}|${MOCK_KEY}|${MOCK_MERCHANT}|${code}`).digest('hex');

async function payfastOptions(options: { skipNotice?: boolean; statusAmount?: string }) {
  await fetch(`${PAYFAST}/mock/options`, { method: 'POST', body: JSON.stringify(options) });
}
async function payfastState(): Promise<{
  transactions: { id: string; basketId: string; amount: string; code: string }[];
  notices: { status: number; params: Record<string, string> }[];
  statusIps: string[];
}> {
  return (await fetch(`${PAYFAST}/mock/state`)).json();
}
async function sendNotice(params: Record<string, string>): Promise<number> {
  return ((await (await fetch(`${PAYFAST}/mock/notify`, { method: 'POST', body: JSON.stringify(params) })).json()) as { status: number }).status;
}

let phone = 3005550100;
/** A guest's checkout of a geometry box (₨100 + ₨89 delivery), paying with `method`; ends on PayFast's page. */
async function guestCheckout(page: Page, method: string) {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/checkout');
  await page.getByLabel('Full name *').fill('Online Payer');
  phone += 1;
  await page.getByLabel('Phone number *').fill(`0${phone}`);
  await page.getByLabel('Address *').fill('House 4, Street 9, Farid Town near the park');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('radio', { name: method }).check();
  await expect(page.getByText('After you place the order you go to PayFast to pay ₨189.')).toBeVisible();
  await page.getByRole('button', { name: 'Place order and pay' }).click();
  await expect(page.getByRole('heading', { name: 'PayFast sandbox (mock)' })).toBeVisible();
  await expect(page.locator('#amount')).toHaveText('Amount: PKR 189');
}

async function customerToken(request: APIRequestContext, account: { email: string; password: string }) {
  const response = await request.post('/api/auth/user-login', { data: { emailOrPhone: account.email, password: account.password } });
  return ((await response.json()) as { token: string }).token;
}

async function stockOf(request: APIRequestContext, productId: number): Promise<number> {
  const product = await (await request.get(`/api/products/${productId}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
  return Number(product.stock);
}

/** A logged-in customer's online order by the API (Ali's, unless another token is given). */
async function apiOrder(request: APIRequestContext, token: string, method = 'payfast_card') {
  const response = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: {
        name: 'Ali Customer',
        email: ACCOUNTS.ali.email,
        phone: ACCOUNTS.ali.phone,
        address: 'House 1, Street 2, Model Town',
        city: 'Sahiwal',
      },
      paymentMethod: method,
      deliveryOption: 'normal',
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return String(((await response.json()) as { orderId: string }).orderId);
}

test('checkout offers cash on delivery and the three PayFast ways, in test mode', async ({ page }) => {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/checkout');
  for (const name of ['Cash on delivery (COD)', 'Bank card or bank account', 'Easypaisa', 'JazzCash']) {
    await expect(page.getByRole('radio', { name })).toBeVisible();
  }
  await expect(page.getByRole('radio', { name: 'Cash on delivery (COD)' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Place order', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'JazzCash' }).check();
  await expect(page.getByText('(Test mode: no real money is taken.)')).toBeVisible();
  await expect(page.getByText('never on this site')).toBeVisible();
});

for (const method of ['Easypaisa', 'JazzCash', 'Bank card or bank account']) {
  test(`a guest pays with ${method}: verified, approved, and the address is cleaned`, async ({ page }) => {
    await guestCheckout(page, method);
    await page.getByRole('button', { name: 'Pay' }).click();
    await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible();
    // PayFast's fields left the address at once.
    await expect(page).toHaveURL('/payment/success');
    await expect(page.locator('main')).toContainText('₨189');
    // PayFast's notice was accepted (it confirmed the payment, or found it confirmed already).
    const notices = (await payfastState()).notices;
    expect(notices.at(-1)?.status).toBe(200);
    await page.getByRole('link', { name: 'View your order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
    const main = page.locator('main');
    await expect(main).toContainText('Order confirmed!');
    await expect(main).toContainText('Approved');
    await expect(main).toContainText('Paid');
    await expect(main).toContainText('Your payment was received online: nothing to pay on delivery');
  });
}

test('a logged-in customer pays, and paying the same order again is refused', async ({ page }) => {
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password);
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/checkout');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('radio', { name: 'Bank card or bank account' }).check();
  await page.getByRole('button', { name: 'Place order and pay' }).click();
  await expect(page.getByRole('heading', { name: 'PayFast sandbox (mock)' })).toBeVisible();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible();
  const orderId = (await page.locator('main').textContent())!.match(/Order #(\d+)/)![1];

  const token = await customerToken(page.request, ACCOUNTS.ali);
  const again = await page.request.post('/api/payments/start', { headers: { Authorization: `Bearer ${token}` }, data: { orderId } });
  expect(again.status()).toBe(409);
  expect(await again.json()).toMatchObject({ code: 'already_paid', message: 'This order is already paid.' });
  // The customer's list says so too.
  await page.goto('/orders');
  await expect(page.locator('main')).toContainText('Paid');
});

test('a declined payment can be tried again, and then goes through', async ({ page }) => {
  await guestCheckout(page, 'Easypaisa');
  await page.getByRole('button', { name: 'Decline' }).click();
  await expect(page).toHaveURL('/payment/failed');
  await expect(page.getByRole('heading', { name: 'Payment not completed' })).toBeVisible();
  await expect(page.locator('main')).toContainText('No money was taken for this attempt.');
  await page.getByRole('button', { name: 'Try paying again' }).click();
  await expect(page.getByRole('heading', { name: 'PayFast sandbox (mock)' })).toBeVisible();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible();
});

test('a cancelled payment: the customer cancels the order, the stock and the cart come back', async ({ page, request }) => {
  const before = await stockOf(request, 3);
  await guestCheckout(page, 'JazzCash');
  expect(await stockOf(request, 3)).toBe(before - 1); // held while the customer pays
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL('/payment/failed');
  await expect(page.getByRole('heading', { name: 'Payment not completed' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel the order' }).click();
  await expect(page.getByRole('heading', { name: 'Order cancelled' })).toBeVisible();
  await expect(page.locator('main')).toContainText('nothing was charged');
  expect(await stockOf(request, 3)).toBe(before);
  await page.getByRole('link', { name: 'Go to your cart' }).click();
  await expect(page.locator('main')).toContainText('Geometry Box');
});

test('a closed tab: the order is released at its deadline, and a late notice is flagged, not counted', async ({ page, request }) => {
  const before = await stockOf(request, 3);
  await payfastOptions({ skipNotice: true });
  await guestCheckout(page, 'Easypaisa');
  const basket = (await page.locator('#basket').textContent())!.replace('Basket: ', '');
  const orderId = basket.split('-')[1];
  // The customer closes the tab here. The deadline passes; the cron releases the order.
  await fetch(`${CONTROL}/payments/overdue`, { method: 'POST', body: JSON.stringify({ orderId }) });
  expect((await request.get('/api/cron/payments-expire')).status()).toBe(401);
  // The test stack's fake CRON_SECRET (scripts/parity/lib/stack.ts).
  const cron = await request.get('/api/cron/payments-expire', { headers: { Authorization: 'Bearer cron-parity-secret-0123456789abcdef' } }); // gitleaks:allow
  expect(cron.status()).toBe(200);
  expect(((await cron.json()) as { released: number }).released).toBeGreaterThanOrEqual(1);
  expect(await stockOf(request, 3)).toBe(before);

  // The customer pays anyway in the open PayFast page: the order stays cancelled, flagged for a refund.
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('heading', { name: 'Payment not received' })).toBeVisible();
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
  expect(details.payment.status).toBe('expired');
  expect(details.payment.attempts[0].status).toBe('paid_late');
  await payfastOptions({});
});

/** The cron at the deadline (the test stack's fake CRON_SECRET, scripts/parity/lib/stack.ts). */
async function runExpiryCron(request: APIRequestContext, orderId: string) {
  await fetch(`${CONTROL}/payments/overdue`, { method: 'POST', body: JSON.stringify({ orderId }) });
  const cron = await request.get('/api/cron/payments-expire', { headers: { Authorization: 'Bearer cron-parity-secret-0123456789abcdef' } }); // gitleaks:allow
  expect(cron.status()).toBe(200);
  return (await cron.json()) as { released: number; paid: number };
}

test('a pending payment stays open (no second payment asked), and is paid at the deadline once PayFast says so', async ({ page, request }) => {
  const before = await stockOf(request, 3);
  await guestCheckout(page, 'JazzCash');
  const basket = (await page.locator('#basket').textContent())!.replace('Basket: ', '');
  const orderId = basket.split('-')[1];
  // PayFast: 001, the bank hasn't finished. Signed, so believed: neither paid nor failed.
  await page.getByRole('button', { name: 'Pending' }).click();
  await expect(page.getByRole('heading', { name: 'Payment still processing' })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("please don't pay again")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try paying again' })).toHaveCount(0);
  expect((await payfastState()).notices.find((notice) => notice.params.basket_id === basket)?.status).toBe(200);
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  let details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
  expect(details.payment.status).toBe('pending_payment');
  expect(details.payment.attempts[0].status).toBe('initiated');
  expect(await stockOf(request, 3)).toBe(before - 1);

  // The bank finishes it, and no notice comes: at the deadline PayFast's record of the basket pays it.
  await fetch(`${PAYFAST}/mock/settle`, { method: 'POST', body: JSON.stringify({ basket }) });
  expect((await runExpiryCron(request, orderId)).paid).toBeGreaterThanOrEqual(1);
  details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
  expect(details.payment.status).toBe('paid');
  expect(details.payment.attempts[0].status).toBe('paid');
  expect(details.status).toBe('approved');
  expect(await stockOf(request, 3)).toBe(before - 1);
  // Every status token named a customer_ip (PayFast requires one).
  expect((await payfastState()).statusIps.every((ip) => ip.length > 0)).toBe(true);
});

test('a lost notice and a closed tab: PayFast’s record of the basket pays the order at its deadline', async ({ request }) => {
  const token = await customerToken(request, ACCOUNTS.ali);
  const orderId = await apiOrder(request, token, 'payfast_card');
  const started = await request.post('/api/payments/start', { headers: { Authorization: `Bearer ${token}` }, data: { orderId } });
  expect(started.status()).toBe(200);
  const form = (await started.json()) as { action: string; fields: Record<string, string> };
  const basket = form.fields.BASKET_ID;
  // The customer pays on PayFast's page; its notice is lost and the browser never comes back.
  await payfastOptions({ skipNotice: true });
  expect((await request.post(form.action, { form: form.fields })).ok()).toBe(true);
  await request.post(`${PAYFAST}/mock/decide`, { form: { basket, outcome: 'paid' }, maxRedirects: 0 });
  await payfastOptions({});
  const status = async () =>
    (
      (await (await request.post('/api/payments/status', { headers: { Authorization: `Bearer ${token}` }, data: { orderId } })).json()) as {
        paymentStatus: string;
      }
    ).paymentStatus;
  expect(await status()).toBe('pending_payment');

  const cron = await runExpiryCron(request, orderId);
  expect(cron.paid).toBeGreaterThanOrEqual(1);
  expect(await status()).toBe('paid');
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
  expect(details.payment.attempts.filter((attempt: { status: string }) => attempt.status === 'paid')).toHaveLength(1);
  expect(details.status).toBe('approved');
});

test('security: forged, unsigned, tampered and replayed notices change nothing', async ({ page, request }) => {
  const token = await customerToken(request, ACCOUNTS.ali);
  const orderId = await apiOrder(request, token, 'payfast_easypaisa');
  const started = await request.post('/api/payments/start', { headers: { Authorization: `Bearer ${token}` }, data: { orderId } });
  expect(started.status()).toBe(200);
  const form = (await started.json()) as { action: string; fields: Record<string, string> };
  // The browser's form holds PayFast's one-time token, never the secured key.
  expect(JSON.stringify(form)).not.toContain(MOCK_KEY);
  const basket = form.fields.BASKET_ID;
  expect(form.fields.TXNAMT).toBe('189');
  const status = async () =>
    (
      (await (await request.post('/api/payments/status', { headers: { Authorization: `Bearer ${token}` }, data: { orderId } })).json()) as {
        paymentStatus: string;
      }
    ).paymentStatus;

  // Unsigned, and signed with another key.
  expect(await sendNotice({ basket_id: basket, err_code: '000', transaction_id: 'X1' })).toBe(400);
  expect(await sendNotice({ basket_id: basket, err_code: '000', transaction_id: 'X1', validation_hash: 'a'.repeat(64) })).toBe(400);
  // Correctly signed, but PayFast has no such transaction.
  expect(await sendNotice({ basket_id: basket, err_code: '000', transaction_id: 'NO-SUCH-TX', validation_hash: hash(basket, '000') })).toBe(400);
  // An unknown basket.
  expect(await sendNotice({ basket_id: 'BDH-1-FFFFFFFFFF', err_code: '000', transaction_id: 'X1', validation_hash: hash('BDH-1-FFFFFFFFFF', '000') })).toBe(
    400,
  );
  expect(await status()).toBe('pending_payment');

  // A tampered amount: PayFast's record says ₨1 was paid for this basket.
  await page.goto('/');
  await page.evaluate(([id]) => sessionStorage.setItem('bdhPayment', JSON.stringify({ orderId: id })), [orderId]);
  const pay = await page.request.post(form.action, { form: form.fields });
  expect(pay.ok()).toBe(true);
  await payfastOptions({ statusAmount: '1' });
  await page.request.post(`${PAYFAST}/mock/decide`, { form: { basket, outcome: 'paid' }, maxRedirects: 0 });
  await payfastOptions({});
  expect(await status()).toBe('pending_payment');
  const tampered = (await payfastState()).notices.at(-1)!;
  expect(tampered.status).toBe(400);

  // Paid for real, then the same notice replayed: still one payment.
  await page.request.post(form.action, { form: form.fields });
  await page.request.post(`${PAYFAST}/mock/decide`, { form: { basket, outcome: 'paid' }, maxRedirects: 0 });
  expect(await status()).toBe('paid');
  const genuine = (await payfastState()).notices.at(-1)!;
  expect(await sendNotice(genuine.params)).toBe(200);
  expect(await sendNotice(genuine.params)).toBe(200);
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
  expect(details.payment.attempts.filter((attempt: { status: string }) => attempt.status === 'paid')).toHaveLength(1);
  expect(details.status).toBe('approved');
});

test('security: nobody starts, reads or cancels another customer’s payment', async ({ request }) => {
  const ali = await customerToken(request, ACCOUNTS.ali);
  const sara = await customerToken(request, ACCOUNTS.sara);
  const orderId = await apiOrder(request, ali);
  for (const path of ['/api/payments/start', '/api/payments/status', '/api/payments/cancel']) {
    expect((await request.post(path, { headers: { Authorization: `Bearer ${sara}` }, data: { orderId } })).status(), path).toBe(404);
    expect((await request.post(path, { data: { orderId } })).status(), path).toBe(404);
    expect((await request.post(path, { data: { orderId, guestToken: 'A'.repeat(43) } })).status(), path).toBe(404);
  }
  // A cash-on-delivery order has no online payment to start.
  const cod = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${ali}` },
    data: {
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: { name: 'Ali', email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: 'House 1, Street 2, Model Town', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliveryOption: 'normal',
    },
  });
  const codId = ((await cod.json()) as { orderId: string }).orderId;
  expect((await request.post('/api/payments/start', { headers: { Authorization: `Bearer ${ali}` }, data: { orderId: codId } })).status()).toBe(404);
  // A method that isn't offered is refused; the browser's amounts are never used.
  const odd = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${ali}` },
    data: { items: [{ id: 3, quantity: 1 }], paymentMethod: 'bitcoin', deliveryOption: 'normal', total: 1 },
  });
  expect(odd.status()).toBe(422);
  // Staff can't move an unpaid online order along (no delivery before payment).
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const moved = await request.put(`/api/orders/${orderId}`, { headers: admin, data: { status: 'approved' } });
  expect(moved.status()).toBe(422);
  expect((await moved.json()).errors).toEqual(['This order is still awaiting its online payment']);
});

test('security: the return address alone never pays; with PayFast’s confirmation it does', async ({ page }) => {
  const token = await customerToken(page.request, ACCOUNTS.ali);
  const orderId = await apiOrder(page.request, token);
  // A return address made up by hand: signed codes can't be made without the key, and PayFast knows no such payment.
  await page.goto('/');
  await page.evaluate(([id]) => sessionStorage.setItem('bdhPayment', JSON.stringify({ orderId: id })), [orderId]);
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password);
  await page.goto(`/payment/success?basket_id=BDH-${orderId}-0000000000&err_code=000&transaction_id=FAKE&validation_hash=${'b'.repeat(64)}`);
  await expect(page).toHaveURL('/payment/success');
  await expect(page.getByRole('heading', { name: 'We could not find this payment' })).toBeVisible();

  // PayFast's notice never arrives (skipped): the return page's check with PayFast's status API pays it.
  await payfastOptions({ skipNotice: true });
  const started = await page.request.post('/api/payments/start', { headers: { Authorization: `Bearer ${token}` }, data: { orderId } });
  const form = (await started.json()) as { action: string; fields: Record<string, string> };
  await page.evaluate(({ action, fields }) => {
    const element = document.createElement('form');
    element.method = 'POST';
    element.action = action;
    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      element.appendChild(input);
    }
    document.body.appendChild(element);
    element.submit();
  }, form);
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('heading', { name: 'Payment received' })).toBeVisible();
  expect((await payfastState()).notices.filter((notice) => notice.params.basket_id === form.fields.BASKET_ID)).toHaveLength(0);
  await payfastOptions({});
});

test('no PayFast key or card field reaches the browser', async ({ page }) => {
  await page.goto('/checkout');
  const scripts = await page.locator('script[src]').evaluateAll((elements) => elements.map((element) => (element as HTMLScriptElement).src));
  for (const src of scripts) {
    const body = await (await page.request.get(src)).text();
    expect(body, src).not.toContain(MOCK_KEY);
    expect(body, src).not.toContain('PAYFAST_SECURED_KEY');
  }
  const settings = await (await page.request.get('/api/settings')).json();
  expect(settings.onlinePayments).toEqual({
    enabled: true,
    provider: 'payfast',
    mode: 'sandbox',
    methods: ['payfast_card', 'payfast_easypaisa', 'payfast_jazzcash'],
    timeoutMinutes: 30,
  });
  expect(JSON.stringify(settings)).not.toContain(MOCK_KEY);
  // The site never asks for card or wallet details itself.
  await expect(page.locator('input[autocomplete^="cc-"], input[name*="card" i], input[name*="cvv" i], input[name*="pin" i]')).toHaveCount(0);
  // Only the configured PayFast host may receive the checkout's form.
  const csp = (await page.request.get('/checkout')).headers()['content-security-policy'];
  expect(csp).toContain(`form-action 'self' ${PAYFAST}`);
});

test('the admin sees each order’s payment, filters by it, and the attempts', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  await page.getByLabel('Payment').selectOption('paid');
  const table = page.locator('table');
  await expect(table.locator('tbody tr').first()).toContainText('Paid');
  await expect(table).not.toContainText('Cash on delivery');
  await page.getByLabel('Payment').selectOption('cod');
  await expect(table.locator('tbody tr').first()).toContainText('Cash on delivery');
  await page.getByLabel('Payment').selectOption('paid');
  await table
    .getByRole('link', { name: /^View order/ })
    .first()
    .click();
  await expect(page.getByRole('list', { name: 'PayFast attempts' })).toContainText('Paid');
  expect(await fitsWidth(page)).toBe(true);
});

test('a refund made in PayFast’s portal is recorded on the paid attempt, at most what was paid', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  await page.getByLabel('Payment').selectOption('paid');
  await page
    .locator('table')
    .getByRole('link', { name: /^View order/ })
    .first()
    .click();
  await page.waitForURL(/\/admin\/orders\/\d+$/);
  const orderId = new URL(page.url()).pathname.split('/').pop()!;
  const attempts = page.getByRole('list', { name: 'PayFast attempts' });
  const paid = attempts.getByRole('listitem').filter({ hasText: 'Paid' }).first();
  await paid.getByRole('button', { name: 'Record a refund' }).click();
  await paid.getByLabel('Amount refunded (₨)').fill('50');
  await paid.getByLabel('Note').fill('One pen arrived broken');
  await paid.getByRole('button', { name: 'Save refund' }).click();
  await expect(paid).toContainText('Refunded ₨50');
  await expect(paid).toContainText('One pen arrived broken');

  // The API: paid attempts only, never more than was paid, staff only.
  const headers = { Authorization: `Bearer ${await adminToken(request)}` };
  const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers })).json();
  const attempt = details.payment.attempts.find((entry: { status: string }) => entry.status === 'paid');
  expect(attempt.refund).toMatchObject({ amount: 50, note: 'One pen arrived broken' });
  const refund = (amount: unknown, extra: Record<string, string> = headers) =>
    request.post(`/api/admin/orders/${orderId}/payments/${attempt.reference}/refund`, { headers: extra, data: { amount } });
  expect((await refund(attempt.amount + 1)).status()).toBe(422);
  expect((await refund('0')).status()).toBe(422);
  expect((await refund(10, {})).status()).toBe(401);
  const failed = details.payment.attempts.find((entry: { status: string }) => entry.status !== 'paid');
  if (failed) {
    expect((await request.post(`/api/admin/orders/${orderId}/payments/${failed.reference}/refund`, { headers, data: { amount: 10 } })).status()).toBe(422);
  }
});
