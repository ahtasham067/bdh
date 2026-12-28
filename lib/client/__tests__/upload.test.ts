import { UPLOAD_TIMEOUT_MS, uploadWithProgress } from '@/lib/client/upload';

jest.mock('@/lib/client/auth-session', () => ({ getAccessToken: jest.fn(async () => 'token-1') }));

// A stand-in for the browser's XMLHttpRequest (the tests run in Node): it records what was set and lets a
// test end the request as the browser would.
class FakeRequest {
  static last: FakeRequest;
  timeout = 0;
  status = 0;
  responseText = '';
  headers: Record<string, string> = {};
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  opened: [string, string] | null = null;
  sent: unknown = null;
  constructor() {
    FakeRequest.last = this;
  }
  open(method: string, url: string) {
    this.opened = [method, url];
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.sent = body;
  }
}

const original = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
beforeAll(() => {
  (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FakeRequest;
});
afterAll(() => {
  (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = original;
});

const started = async () => {
  // The token is read first; the request is made on the next turn.
  await new Promise((resolve) => setImmediate(resolve));
  return FakeRequest.last;
};

describe('uploadWithProgress', () => {
  it('sends the file with the token and a time limit, and answers with the status and the JSON', async () => {
    const progress = jest.fn();
    const result = uploadWithProgress('admin', '/api/products/7/images', new FormData(), progress);
    const request = await started();
    expect(request.opened).toEqual(['POST', '/api/products/7/images']);
    expect(request.headers).toEqual({ Accept: 'application/json', Authorization: 'Bearer token-1' });
    expect(request.timeout).toBe(UPLOAD_TIMEOUT_MS);
    request.upload.onprogress!({ lengthComputable: true, loaded: 1, total: 4 });
    expect(progress).toHaveBeenLastCalledWith(0.25);
    request.status = 201;
    request.responseText = '{"images":[]}';
    request.onload!();
    await expect(result).resolves.toEqual({ status: 201, data: { images: [] } });
    expect(progress).toHaveBeenLastCalledWith(1);
  });

  it('fails, rather than waiting for ever, when the time limit passes', async () => {
    const result = uploadWithProgress('admin', '/api/products/7/images', new FormData(), () => undefined);
    const request = await started();
    request.ontimeout!();
    await expect(result).rejects.toThrow(new TypeError('The upload took too long.'));
  });

  it('fails when the server cannot be reached or the upload is stopped', async () => {
    const unreachable = uploadWithProgress('admin', '/api/products/7/images', new FormData(), () => undefined);
    (await started()).onerror!();
    await expect(unreachable).rejects.toThrow('The upload could not reach the server.');
    const stopped = uploadWithProgress('admin', '/api/products/7/images', new FormData(), () => undefined);
    (await started()).onabort!();
    await expect(stopped).rejects.toThrow('The upload was stopped.');
  });
});
