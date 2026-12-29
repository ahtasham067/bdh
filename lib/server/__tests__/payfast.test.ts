import { createHash } from 'node:crypto';
import { hashMatches, payfastAmount, payfastConfig, PayfastProvider, validationHash, type PayfastConfig } from '../payments/payfast';
import { methodOffered, offeredMethods, onlinePaymentsEnabled, paymentTimeoutMinutes } from '../payments';

// Test values only: never a real merchant's.
const SANDBOX = { PAYFAST_ENABLED: 'true', PAYFAST_ENV: 'sandbox', PAYFAST_MERCHANT_ID: '102', PAYFAST_SECURED_KEY: 'test-secured-key' };

const config = (overrides: Partial<PayfastConfig> = {}): PayfastConfig => ({
  mode: 'sandbox',
  merchantId: '102',
  securedKey: 'test-secured-key',
  merchantName: 'Test Shop',
  apiBase: 'https://ipguat.apps.net.pk',
  statusBase: 'https://ipguat.apps.net.pk:8443',
  ...overrides,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => jest.restoreAllMocks());

describe('payfastConfig', () => {
  it('is off unless switched on, whatever keys are set', () => {
    for (const enabled of [undefined, '', 'false', 'yes', 'TRUE ']) {
      expect(payfastConfig({ ...SANDBOX, PAYFAST_ENABLED: enabled })).toBeNull();
    }
    expect(payfastConfig({ ...SANDBOX, PAYFAST_ENABLED: ' true ' })).not.toBeNull();
    expect(onlinePaymentsEnabled({ ...SANDBOX, PAYFAST_ENABLED: 'false' })).toBe(false);
  });

  it('is off without the mode, the merchant id or the secured key', () => {
    expect(payfastConfig({})).toBeNull();
    expect(payfastConfig({ ...SANDBOX, PAYFAST_ENV: 'test' })).toBeNull();
    expect(payfastConfig({ ...SANDBOX, PAYFAST_SECURED_KEY: ' ' })).toBeNull();
    expect(payfastConfig({ ...SANDBOX, PAYFAST_MERCHANT_ID: '' })).toBeNull();
  });

  it('uses the sandbox or live host of its mode, with the status API on port 8443', () => {
    expect(payfastConfig(SANDBOX)).toMatchObject({ mode: 'sandbox', apiBase: 'https://ipguat.apps.net.pk', statusBase: 'https://ipguat.apps.net.pk:8443' });
    expect(payfastConfig({ ...SANDBOX, PAYFAST_ENV: 'live' })).toMatchObject({
      mode: 'live',
      apiBase: 'https://ipg1.apps.net.pk',
      statusBase: 'https://ipg1.apps.net.pk:8443',
    });
  });

  it('reads values cleaned of pasted spaces, line breaks and surrounding quotes; the environment in any case', () => {
    expect(
      payfastConfig({ PAYFAST_ENABLED: '"true"', PAYFAST_ENV: ' Sandbox\n', PAYFAST_MERCHANT_ID: "'102'", PAYFAST_SECURED_KEY: ' "test-secured-key"\r\n' }),
    ).toMatchObject({ mode: 'sandbox', merchantId: '102', securedKey: 'test-secured-key' });
    expect(payfastConfig({ ...SANDBOX, PAYFAST_SECURED_KEY: '""' })).toBeNull();
  });

  it('no longer reads PAYFAST_MODE: off until it is renamed, said once in the log by name only', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { PAYFAST_ENV: _unused, ...old } = { ...SANDBOX, PAYFAST_MODE: 'sandbox' };
    void _unused;
    expect(payfastConfig(old)).toBeNull();
    expect(payfastConfig(old)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('PAYFAST_ENV');
    expect(String(warn.mock.calls[0][0])).not.toContain('test-secured-key');
  });

  it('never mixes sandbox and live: a host override of the other environment turns payment off', () => {
    expect(payfastConfig({ ...SANDBOX, PAYFAST_API_BASE: 'https://ipg1.apps.net.pk' })).toBeNull();
    expect(payfastConfig({ ...SANDBOX, PAYFAST_STATUS_API_BASE: 'https://ipg1.apps.net.pk:8443' })).toBeNull();
    const live = { ...SANDBOX, PAYFAST_ENV: 'live', VERCEL_ENV: 'production' };
    expect(payfastConfig({ ...live, PAYFAST_API_BASE: 'https://ipguat.apps.net.pk' })).toBeNull();
    expect(payfastConfig({ ...live, PAYFAST_STATUS_API_BASE: 'https://ipguat.apps.net.pk:8443' })).toBeNull();
    expect(payfastConfig(live)).toMatchObject({ apiBase: 'https://ipg1.apps.net.pk' });
  });

  it('refuses live keys outside Vercel production, and sandbox keys inside it', () => {
    expect(payfastConfig({ ...SANDBOX, PAYFAST_ENV: 'live', VERCEL_ENV: 'preview' })).toBeNull();
    expect(payfastConfig({ ...SANDBOX, PAYFAST_ENV: 'live', VERCEL_ENV: 'production' })).not.toBeNull();
    expect(payfastConfig({ ...SANDBOX, VERCEL_ENV: 'production' })).toBeNull();
    expect(payfastConfig({ ...SANDBOX, VERCEL_ENV: 'preview' })).not.toBeNull();
  });

  it('calls https hosts only, except a mock on this machine', () => {
    expect(payfastConfig({ ...SANDBOX, PAYFAST_API_BASE: 'http://payfast.example.com' })).toBeNull();
    expect(payfastConfig({ ...SANDBOX, PAYFAST_API_BASE: 'not a url' })).toBeNull();
    expect(payfastConfig({ ...SANDBOX, PAYFAST_API_BASE: 'http://127.0.0.1:4010/', PAYFAST_STATUS_API_BASE: 'http://127.0.0.1:4010/status' })).toMatchObject({
      apiBase: 'http://127.0.0.1:4010',
      statusBase: 'http://127.0.0.1:4010/status',
    });
  });

  it('keeps the payment deadline between 10 and 240 minutes', () => {
    expect(paymentTimeoutMinutes({})).toBe(30);
    expect(paymentTimeoutMinutes({ PAYMENT_TIMEOUT_MINUTES: '45' })).toBe(45);
    expect(paymentTimeoutMinutes({ PAYMENT_TIMEOUT_MINUTES: '5' })).toBe(30);
    expect(paymentTimeoutMinutes({ PAYMENT_TIMEOUT_MINUTES: 'abc' })).toBe(30);
  });
});

describe('the validation hash', () => {
  it('is the SHA-256 of basket|secured key|merchant id|code, in lowercase hex', () => {
    const expected = createHash('sha256').update('BAS-01|jdnkaabcks|102|000').digest('hex');
    expect(validationHash({ securedKey: 'jdnkaabcks', merchantId: '102' }, 'BAS-01', '000')).toBe(expected);
  });

  it('matches in any case, and never an empty or different hash', () => {
    const hash = validationHash(config(), 'BDH-1-AB12CD34EF', '000');
    expect(hashMatches(hash, hash.toUpperCase())).toBe(true);
    expect(hashMatches(hash, ` ${hash} `)).toBe(true);
    expect(hashMatches(hash, null)).toBe(false);
    expect(hashMatches(hash, '')).toBe(false);
    expect(hashMatches(hash, hash.slice(0, -1))).toBe(false);
    expect(hashMatches(hash, `${hash.slice(0, -1)}0` === hash ? `${hash.slice(0, -1)}1` : `${hash.slice(0, -1)}0`)).toBe(false);
  });
});

describe('PayfastProvider.readNotice', () => {
  const provider = new PayfastProvider(config());
  const signed = (basket: string, code: string) => validationHash(config(), basket, code);

  it('believes the basket and code only with the right hash', () => {
    const notice = provider.readNotice(
      new URLSearchParams({
        basket_id: 'BDH-1-AB12CD34EF',
        err_code: '000',
        transaction_id: 'TX9',
        validation_hash: signed('BDH-1-AB12CD34EF', '000'),
        PaymentName: 'Card',
      }),
    );
    expect(notice).toEqual({
      reference: 'BDH-1-AB12CD34EF',
      transactionId: 'TX9',
      code: '000',
      paymentName: 'Card',
      signed: true,
      saysPaid: true,
      open: false,
    });
  });

  it('refuses a forged, tampered or unsigned notice', () => {
    const hash = signed('BDH-1-AB12CD34EF', '999');
    // The failure's hash, with the code changed to success.
    expect(provider.readNotice(new URLSearchParams({ basket_id: 'BDH-1-AB12CD34EF', err_code: '000', validation_hash: hash }))?.signed).toBe(false);
    // Another order's basket with this one's hash.
    expect(provider.readNotice(new URLSearchParams({ basket_id: 'BDH-2-AB12CD34EF', err_code: '999', validation_hash: hash }))?.signed).toBe(false);
    expect(provider.readNotice(new URLSearchParams({ basket_id: 'BDH-1-AB12CD34EF', err_code: '000' }))?.signed).toBe(false);
    // A hash made with another key.
    const other = validationHash(config({ securedKey: 'someone-else' }), 'BDH-1-AB12CD34EF', '000');
    expect(provider.readNotice(new URLSearchParams({ basket_id: 'BDH-1-AB12CD34EF', err_code: '000', validation_hash: other }))?.signed).toBe(false);
    expect(provider.readNotice(new URLSearchParams({ err_code: '000' }))).toBeNull();
  });

  it('reads a failure as not paid', () => {
    const notice = provider.readNotice(
      new URLSearchParams({ basket_id: 'BDH-1-AB12CD34EF', err_code: '97', validation_hash: signed('BDH-1-AB12CD34EF', '97') }),
    );
    expect(notice).toMatchObject({ signed: true, saysPaid: false, open: false, code: '97' });
  });

  it('reads 001 (pending), 002 (time out) and 79 (alternate success) as not finished: neither paid nor failed', () => {
    for (const code of ['001', '002', '79']) {
      const notice = provider.readNotice(
        new URLSearchParams({ basket_id: 'BDH-1-AB12CD34EF', err_code: code, validation_hash: signed('BDH-1-AB12CD34EF', code) }),
      );
      expect(notice).toMatchObject({ signed: true, saysPaid: false, open: true, code });
    }
  });
});

describe('PayfastProvider.start', () => {
  it('gets a token with the secured key, and gives the browser a form without it', async () => {
    const fetched = jest.spyOn(global, 'fetch').mockResolvedValue(json({ MERCHANT_ID: '102', ACCESS_TOKEN: 'one-time-token' }) as never);
    const provider = new PayfastProvider(config());
    const form = await provider.start({
      reference: 'BDH-7-0A1B2C3D4E',
      amount: 1250,
      description: 'Bharawan Di Hatti order #7',
      method: 'easypaisa',
      customer: { email: 'ali@example.com', phone: '03001234567' },
      urls: {
        success: 'https://shop.test/payment/success',
        failure: 'https://shop.test/payment/failed',
        notify: 'https://shop.test/api/payments/payfast/notify',
      },
    });

    const [url, init] = fetched.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://ipguat.apps.net.pk/Ecommerce/api/Transaction/GetAccessToken');
    const sent = new URLSearchParams(init.body as URLSearchParams);
    expect(Object.fromEntries(sent)).toEqual({
      MERCHANT_ID: '102',
      SECURED_KEY: 'test-secured-key',
      BASKET_ID: 'BDH-7-0A1B2C3D4E',
      TXNAMT: '1250',
      CURRENCY_CODE: 'PKR',
    });

    expect(form.action).toBe('https://ipguat.apps.net.pk/Ecommerce/api/Transaction/PostTransaction');
    expect(form.fields).toMatchObject({
      MERCHANT_ID: '102',
      TOKEN: 'one-time-token',
      BASKET_ID: 'BDH-7-0A1B2C3D4E',
      TXNAMT: '1250',
      CURRENCY_CODE: 'PKR',
      SUCCESS_URL: 'https://shop.test/payment/success',
      FAILURE_URL: 'https://shop.test/payment/failed',
      CHECKOUT_URL: 'https://shop.test/api/payments/payfast/notify',
    });
    // The secured key never reaches the browser.
    expect(JSON.stringify(form)).not.toContain('test-secured-key');
  });

  it('charges whole rupees only', async () => {
    expect(payfastAmount(150)).toBe('150');
    for (const amount of [0, -5, 10.5, Number.NaN]) expect(() => payfastAmount(amount)).toThrow();
  });

  it('fails cleanly when PayFast refuses or gives no token', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(json({ error: 'nope' }, 401) as never);
    const provider = new PayfastProvider(config());
    const request = {
      reference: 'BDH-7-0A1B2C3D4E',
      amount: 100,
      description: 'x',
      method: 'card' as const,
      customer: { email: null, phone: null },
      urls: { success: 's', failure: 'f', notify: 'n' },
    };
    await expect(provider.start(request)).rejects.toMatchObject({ reason: 'token_refused' });
    jest.spyOn(global, 'fetch').mockResolvedValue(json({ MERCHANT_ID: '102' }) as never);
    await expect(provider.start(request)).rejects.toMatchObject({ reason: 'token_missing' });
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
    await expect(provider.start(request)).rejects.toMatchObject({ reason: 'token_unreachable' });
  });
});

describe('PayfastProvider.fetchTransaction', () => {
  it('reads PayFast’s record of the transaction with a status token', async () => {
    const fetched = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(json({ token: 'status-token' }) as never)
      .mockResolvedValueOnce(
        json({ basket_id: 'BDH-7-0A1B2C3D4E', status_code: '000', transaction_amount: '1250.00', transaction_id: 'TX1', PaymentName: 'Easypaisa' }) as never,
      );
    const transaction = await new PayfastProvider(config()).fetchTransaction('TX1');
    expect(transaction).toEqual({
      found: true,
      reference: 'BDH-7-0A1B2C3D4E',
      transactionId: 'TX1',
      paid: true,
      open: false,
      amount: 1250,
      currency: null,
      code: '000',
      paymentName: 'Easypaisa',
    });
    const [tokenUrl, tokenInit] = fetched.mock.calls[0] as [string, RequestInit];
    expect(tokenUrl).toBe('https://ipguat.apps.net.pk:8443/api/token');
    // PayFast's reference: merchant_id, secured_key, grant_type and customer_ip (required), here the server's.
    expect(Object.fromEntries(new URLSearchParams(tokenInit.body as URLSearchParams))).toEqual({
      merchant_id: '102',
      secured_key: 'test-secured-key',
      grant_type: 'client_credentials',
      customer_ip: '127.0.0.1',
    });
    const [statusUrl, statusInit] = fetched.mock.calls[1] as [string, RequestInit & { headers: Record<string, string> }];
    expect(statusUrl).toBe('https://ipguat.apps.net.pk:8443/api/transaction/TX1');
    expect(statusInit.headers.authorization).toBe('Bearer status-token');
  });

  it('says an unknown or failed transaction is not paid', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(json({ token: 't' }) as never)
      .mockResolvedValueOnce(json({ status_code: '404', message: 'not found' }) as never);
    expect(await new PayfastProvider(config()).fetchTransaction('NOPE')).toMatchObject({ found: false, paid: false, amount: null });
  });

  it('encodes the transaction id in the address', async () => {
    const fetched = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(json({ token: 't' }) as never)
      .mockResolvedValueOnce(json({}) as never);
    await new PayfastProvider(config()).fetchTransaction('../../admin?x=1');
    expect((fetched.mock.calls[1] as [string])[0]).toBe('https://ipguat.apps.net.pk:8443/api/transaction/..%2F..%2Fadmin%3Fx%3D1');
  });
});

describe('PayFast status API: customer_ip, pending codes, the basket lookup', () => {
  it('sends the customer’s address as customer_ip; anything that isn’t an IP becomes the server’s', async () => {
    const fetched = jest.spyOn(global, 'fetch').mockImplementation(async () => json({ token: 't', basket_id: 'B', status_code: '000' }) as never);
    const provider = new PayfastProvider(config());
    await provider.fetchTransaction('TX1', { customerIp: '203.0.113.7' });
    await provider.fetchTransaction('TX1', { customerIp: 'not-an-ip; drop' });
    await provider.fetchTransaction('TX1', { customerIp: '2001:db8::1' });
    const ips = fetched.mock.calls
      .filter(([url]) => String(url).endsWith('/api/token'))
      .map(([, init]) => new URLSearchParams((init as RequestInit).body as URLSearchParams).get('customer_ip'));
    expect(ips).toEqual(['203.0.113.7', '127.0.0.1', '2001:db8::1']);
  });

  it('a pending or timed-out record is open, not paid', async () => {
    for (const code of ['001', '002', '79']) {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(json({ token: 't' }) as never)
        .mockResolvedValueOnce(json({ basket_id: 'BDH-7-0A1B2C3D4E', status_code: code, transaction_amount: '100' }) as never);
      expect(await new PayfastProvider(config()).fetchTransaction('TX1')).toMatchObject({ found: true, paid: false, open: true, code });
    }
  });

  it('looks a basket up when no transaction id is known: the paid record, else the last; none is not found', async () => {
    const fetched = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(json({ token: 't' }) as never)
      .mockResolvedValueOnce(
        json([
          { basket_id: 'BDH-7-0A1B2C3D4E', status_code: '97', transaction_id: 'T1', transaction_amount: '100' },
          { basket_id: 'BDH-7-0A1B2C3D4E', status_code: '00', transaction_id: 'T2', transaction_amount: '100' },
          { basket_id: 'BDH-8-0A1B2C3D4E', status_code: '00', transaction_id: 'T3', transaction_amount: '100' },
        ]) as never,
      );
    const provider = new PayfastProvider(config());
    expect(await provider.fetchTransactionByReference('BDH-7-0A1B2C3D4E', { customerIp: '203.0.113.7' })).toMatchObject({
      found: true,
      paid: true,
      transactionId: 'T2',
      amount: 100,
    });
    expect((fetched.mock.calls[1] as [string])[0]).toBe('https://ipguat.apps.net.pk:8443/api/transaction/basket_id/BDH-7-0A1B2C3D4E');

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(json({ token: 't' }) as never)
      .mockResolvedValueOnce(json({ status_code: '404', status_msg: 'Transaction not found' }) as never);
    expect(await provider.fetchTransactionByReference('BDH-9-0A1B2C3D4E')).toMatchObject({ found: false, paid: false, open: false });

    // Another basket's record never answers for this one.
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(json({ token: 't' }) as never)
      .mockResolvedValueOnce(json({ basket_id: 'BDH-8-0A1B2C3D4E', status_code: '00' }) as never);
    expect(await provider.fetchTransactionByReference('BDH-7-0A1B2C3D4E')).toMatchObject({ found: false, paid: false });
  });

  it('keeps PayFast’s code and message of a refusal for the log, never the key, the merchant id or a token', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(json({ code: '97', message: 'Invalid merchant 102 with key test-secured-key' }, 400) as never);
    const error = await new PayfastProvider(config()).fetchTransaction('TX1').catch((failure: unknown) => failure);
    expect(error).toMatchObject({ reason: 'status_token_refused', detail: 'HTTP 400: code 97: Invalid merchant [hidden] with key [hidden]' });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(json({ token: 'secret-status-token' }) as never)
      .mockResolvedValueOnce(json({ status_code: '401', status_msg: 'Unauthorized' }, 401) as never);
    const refused = await new PayfastProvider(config()).fetchTransaction('TX1').catch((failure: unknown) => failure);
    expect(refused).toMatchObject({ reason: 'status_refused', detail: 'HTTP 401: code 401: Unauthorized' });
    expect(JSON.stringify(refused)).not.toContain('secret-status-token');
  });
});

describe('a PayFast server that is down', () => {
  afterEach(() => jest.restoreAllMocks());

  it('logs the HTTP status and Cloudflare’s words when the sandbox origin is unreachable', async () => {
    // What ipguat.apps.net.pk answered on 29 Dec 2026 while PayFast's sandbox server was offline.
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        json(
          { title: 'Error 523: Origin is unreachable', status: 523, error_code: 523, error_name: 'origin_unreachable', cloudflare_error: true },
          523,
        ) as never,
      );
    const request = {
      reference: 'BDH-7-0A1B2C3D4E',
      amount: 100,
      description: 'x',
      method: 'card' as const,
      customer: { email: null, phone: null },
      urls: { success: 's', failure: 'f', notify: 'n' },
    };
    await expect(new PayfastProvider(config()).start(request)).rejects.toMatchObject({
      reason: 'token_refused',
      detail: 'HTTP 523: code 523: Error 523: Origin is unreachable',
    });
  });

  it('logs the HTTP status when the answer is not JSON', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }) as never);
    const error = await new PayfastProvider(config()).fetchTransaction('TX1').catch((failure: unknown) => failure);
    expect(error).toMatchObject({ reason: 'status_token_refused', detail: 'HTTP 502: no JSON answer' });
  });
});

describe('offeredMethods', () => {
  it('offers every way to pay by default, none while online payment is off', () => {
    expect(offeredMethods(SANDBOX)).toEqual(['payfast_card', 'payfast_easypaisa', 'payfast_jazzcash']);
    expect(offeredMethods({ ...SANDBOX, PAYFAST_ENABLED: 'false' })).toEqual([]);
  });

  it('narrows to PAYFAST_METHODS, in the checkout order; unknown names alone mean all', () => {
    expect(offeredMethods({ ...SANDBOX, PAYFAST_METHODS: 'jazzcash, Card' })).toEqual(['payfast_card', 'payfast_jazzcash']);
    expect(offeredMethods({ ...SANDBOX, PAYFAST_METHODS: 'bitcoin' })).toEqual(['payfast_card', 'payfast_easypaisa', 'payfast_jazzcash']);
    expect(methodOffered('payfast_easypaisa', { ...SANDBOX, PAYFAST_METHODS: 'card' })).toBe(false);
    expect(methodOffered('payfast_card', { ...SANDBOX, PAYFAST_METHODS: 'card' })).toBe(true);
    expect(methodOffered('cod', SANDBOX)).toBe(false);
  });
});
