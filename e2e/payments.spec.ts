import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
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
  // The way it was paid, not a fixed "COD".
  await expect(page.locator('main').getByText('Card / bank account (PayFast)').first()).toBeVisible();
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

// --- The mobile app (docs/PAYMENTS.md, "The mobile app"): it opens PayFast's page from a link, and never
// believes the browser: only POST /api/payments/status says whether an order is paid.
const FROM_THE_APP = { 'X-App-Platform': 'android', 'X-App-Version': '1.0.0' };
type AppPayment = { orderId: string; guestToken: string; reference: string; link: string };
type AppStatus = {
  paymentStatus: string;
  processing: boolean;
  canRetry: boolean;
  expiresAt: string | null;
  lastAttempt: { status: string } | null;
  outcome?: string;
};

/** A guest's order from the app, and its first payment attempt: `link` is redirectUrl on the tests' own address. */
async function appPayment(request: APIRequestContext, method = 'payfast_easypaisa'): Promise<AppPayment> {
  phone += 1;
  const placed = await request.post('/api/orders', {
    headers: { ...FROM_THE_APP, 'Idempotency-Key': randomUUID() },
    data: {
      guest: true,
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: { name: 'App Payer', phone: `0${phone}`, address: 'House 4, Street 9, Farid Town near the park', city: 'Sahiwal' },
      paymentMethod: method,
      deliveryType: 'delivery',
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const { orderId, guestToken } = (await placed.json()) as { orderId: string; guestToken: string };
  const key = randomUUID();
  const start = () => request.post('/api/payments/start', { headers: { ...FROM_THE_APP, 'Idempotency-Key': key }, data: { orderId, guestToken } });
  const started = await start();
  expect(started.status(), await started.text()).toBe(200);
  const answer = (await started.json()) as { reference: string; redirectUrl: string };
  // The app gets the link only: none of PayFast's fields, and nothing readable about the customer in it.
  expect(Object.keys(answer).sort()).toEqual(['redirectUrl', 'reference']);
  expect(answer.reference).toMatch(new RegExp(`^BDH-${orderId}-[0-9A-F]{10}$`));
  expect(answer.redirectUrl).toMatch(/^http:\/\/localhost:3000\/payment\/open\?s=v1\.[\w.-]+$/);
  // The same tap sent again: the same attempt.
  const again = await start();
  expect(again.headers()['idempotent-replayed']).toBe('true');
  expect(await again.json()).toEqual(answer);
  const { pathname, search } = new URL(answer.redirectUrl);
  return { orderId, guestToken, reference: answer.reference, link: `${pathname}${search}` };
}

async function appStatus(request: APIRequestContext, payment: AppPayment, check = false): Promise<AppStatus> {
  const { orderId, guestToken } = payment;
  const response = await request.post('/api/payments/status', { headers: FROM_THE_APP, data: { orderId, guestToken, ...(check && { check: true }) } });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as AppStatus;
}

test('the app: its link opens PayFast’s page, and paying there leads back to the app', async ({ page, request }) => {
  const payment = await appPayment(request);
  const opened = await page.goto(payment.link);
  expect(opened?.request().redirectedFrom()).toBeNull();
  await expect(page.getByRole('heading', { name: 'PayFast sandbox (mock)' })).toBeVisible();
  await expect(page.locator('#amount')).toHaveText('Amount: PKR 189');
  await expect(page.locator('#basket')).toHaveText(`Basket: ${payment.reference}`);
  await page.getByRole('button', { name: 'Pay' }).click();
  // The page back to the app: PayFast's fields leave the address, and it says nothing about the payment.
  await expect(page.getByRole('heading', { name: 'Back to the BDH app' })).toBeVisible();
  await expect(page).toHaveURL('/payment/app/success');
  await expect(page.getByRole('link', { name: 'Back to the BDH app' })).toHaveAttribute('href', `bdh://payment/${payment.orderId}`);
  // Neither page loads anything else (no Meta Pixel).
  await expect(page.locator('script[src], link, iframe, img')).toHaveCount(0);
  expect(await appStatus(request, payment)).toMatchObject({ paymentStatus: 'paid', processing: false, canRetry: false, lastAttempt: { status: 'paid' } });
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const details = await (await request.get(`/api/admin/orders/${payment.orderId}`, { headers: admin })).json();
  expect(details.status).toBe('approved');
  expect(details.payment.attempts[0]).toMatchObject({ reference: payment.reference, status: 'paid' });
});

test('the app: PayFast’s notice lost, the customer’s return still pays the order', async ({ page, request }) => {
  const payment = await appPayment(request, 'payfast_card');
  await payfastOptions({ skipNotice: true });
  await page.goto(payment.link);
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('heading', { name: 'Back to the BDH app' })).toBeVisible();
  await payfastOptions({});
  expect((await payfastState()).notices.filter((notice) => notice.params.basket_id === payment.reference)).toHaveLength(0);
  expect((await appStatus(request, payment)).paymentStatus).toBe('paid');
});

test('the app: declined or cancelled at PayFast, another attempt is offered, at most five', async ({ page, request }) => {
  const payment = await appPayment(request);
  await page.goto(payment.link);
  await page.getByRole('button', { name: 'Decline' }).click();
  await expect(page).toHaveURL('/payment/app/failed');
  await expect(page.getByRole('link', { name: 'Back to the BDH app' })).toHaveAttribute('href', `bdh://payment/${payment.orderId}`);
  const declined = await appStatus(request, payment);
  expect(declined).toMatchObject({ paymentStatus: 'pending_payment', processing: false, canRetry: true, lastAttempt: { status: 'failed' } });
  expect(Date.parse(declined.expiresAt ?? '')).toBeGreaterThan(Date.now());
  for (let attempt = 2; attempt <= 5; attempt += 1) {
    const retry = await request.post('/api/payments/start', { headers: FROM_THE_APP, data: { orderId: payment.orderId, guestToken: payment.guestToken } });
    expect(retry.status()).toBe(200);
  }
  expect((await appStatus(request, payment)).canRetry).toBe(false);
  const sixth = await request.post('/api/payments/start', { headers: FROM_THE_APP, data: { orderId: payment.orderId, guestToken: payment.guestToken } });
  expect(sixth.status()).toBe(409);
  expect((await sixth.json()).code).toBe('too_many_attempts');
  // The customer gives up: the order is cancelled, nothing was charged.
  const cancelled = await request.post('/api/payments/cancel', { headers: FROM_THE_APP, data: { orderId: payment.orderId, guestToken: payment.guestToken } });
  expect(await cancelled.json()).toMatchObject({ paymentStatus: 'cancelled', processing: false, canRetry: false, expiresAt: null });
});

test('the app: closed on PayFast’s page, a check with PayFast tells paid, unfinished and unpaid apart', async ({ page, request }) => {
  await payfastOptions({ skipNotice: true });
  const pay = async (payment: AppPayment, outcome: string) => {
    await page.goto(payment.link);
    await expect(page.getByRole('heading', { name: 'PayFast sandbox (mock)' })).toBeVisible();
    // Decided on PayFast's page, and the browser closed before it came back: no notice, no return.
    await request.post(`${PAYFAST}/mock/decide`, { form: { basket: payment.reference, outcome }, maxRedirects: 0 });
  };

  // Paid: PayFast's record says so.
  const paid = await appPayment(request);
  await pay(paid, 'paid');
  expect(await appStatus(request, paid)).toMatchObject({ paymentStatus: 'pending_payment', processing: false });
  expect(await appStatus(request, paid, true)).toMatchObject({ paymentStatus: 'paid', outcome: 'paid' });

  // Not finished at the bank: remembered, so an app opened again offers no second payment.
  const slow = await appPayment(request);
  await pay(slow, 'pending');
  expect(await appStatus(request, slow, true)).toMatchObject({ paymentStatus: 'pending_payment', processing: true, outcome: 'open' });
  expect(await appStatus(request, slow)).toMatchObject({ paymentStatus: 'pending_payment', processing: true, lastAttempt: { status: 'initiated' } });
  // Then the bank refuses it.
  await fetch(`${PAYFAST}/mock/settle`, { method: 'POST', body: JSON.stringify({ basket: slow.reference, code: '97' }) });
  expect(await appStatus(request, slow, true)).toMatchObject({ paymentStatus: 'pending_payment', processing: false, canRetry: true, outcome: 'unpaid' });

  // Closed without paying: PayFast knows no such payment.
  const left = await appPayment(request);
  await page.goto(left.link);
  await expect(page.getByRole('heading', { name: 'PayFast sandbox (mock)' })).toBeVisible();
  expect(await appStatus(request, left, true)).toMatchObject({ paymentStatus: 'pending_payment', processing: false, canRetry: true, outcome: 'unpaid' });
  await payfastOptions({});
});

test('the app: PayFast’s own notice of an unfinished payment is remembered too', async ({ page, request }) => {
  const payment = await appPayment(request, 'payfast_jazzcash');
  await page.goto(payment.link);
  await page.getByRole('button', { name: 'Pending' }).click();
  await expect(page.getByRole('heading', { name: 'Back to the BDH app' })).toBeVisible();
  expect(await appStatus(request, payment)).toMatchObject({ paymentStatus: 'pending_payment', processing: true });
  await fetch(`${PAYFAST}/mock/settle`, { method: 'POST', body: JSON.stringify({ basket: payment.reference }) });
  expect(await appStatus(request, payment, true)).toMatchObject({ paymentStatus: 'paid', processing: false });
});

test('the app: an altered link, a forged return and an unknown page change nothing', async ({ page, request }) => {
  const payment = await appPayment(request);
  const altered = await page.goto(payment.link.replace('s=v1.', 's=v1.A'));
  expect(altered?.status()).toBe(410);
  await expect(page.getByRole('heading', { name: 'This payment link has expired' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to the BDH app' })).toHaveAttribute('href', 'bdh://payment');

  const forged = new URLSearchParams({ basket_id: payment.reference, err_code: '000', transaction_id: 'FAKE', validation_hash: 'b'.repeat(64) });
  for (const send of [() => request.get(`/payment/app/success?${forged}`), () => request.post('/payment/app/success', { form: Object.fromEntries(forged) })]) {
    const response = await send();
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    expect(await response.text()).toContain(`bdh://payment/${payment.orderId}`);
  }
  // Signed as PayFast would, but PayFast has no such transaction.
  const signed = new URLSearchParams({
    basket_id: payment.reference,
    err_code: '000',
    transaction_id: 'NO-SUCH',
    validation_hash: hash(payment.reference, '000'),
  });
  expect((await request.get(`/payment/app/success?${signed}`)).status()).toBe(200);
  expect(await appStatus(request, payment)).toMatchObject({ paymentStatus: 'pending_payment', lastAttempt: { status: 'initiated' } });
  // Nothing sent, or an unknown payment: the way back to the app, without an order.
  for (const query of ['', '?basket_id=BDH-1-0000000000&err_code=000'])
    expect(await (await request.get(`/payment/app/failed${query}`)).text()).toContain('"bdh://payment"');
  expect((await request.get('/payment/app/other')).status()).toBe(404);
});

test('the app: Back from PayFast’s page shows a button instead of posting again', async ({ page, request }) => {
  const payment = await appPayment(request);
  await page.goto(payment.link);
  await expect(page.getByRole('heading', { name: 'PayFast sandbox (mock)' })).toBeVisible();
  // As a browser that kept the page in its history: it was opened once, so it waits for a tap.
  await page.addInitScript(() => {
    if (location.pathname === '/payment/open') history.replaceState('opened', '');
  });
  await page.goto(payment.link);
  await expect(page.getByRole('heading', { name: 'Opening PayFast…' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue to PayFast' }).click();
  await expect(page.getByRole('heading', { name: 'PayFast sandbox (mock)' })).toBeVisible();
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
