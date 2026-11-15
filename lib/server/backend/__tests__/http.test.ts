import {
  BadRequest,
  idListParam,
  NotAuthorized,
  ParameterMissing,
  parseNested,
  permit,
  readParams,
  RecordNotFound,
  renderError,
  Unprocessable,
  renderException,
  requireParam,
} from '../http';

const PRODUCT = { key: 'product', attributes: ['name', 'stock'] };

function jsonRequest(body: string, url = 'http://backend.internal/api/products?page=2') {
  return new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
}

describe('parseNested (Rack nested params)', () => {
  test('brackets become hashes and [] arrays', () => {
    expect(
      parseNested([
        ['product[name]', 'Pen'],
        ['product[size][code]', 'S'],
        ['ids[]', '1'],
        ['ids[]', '2'],
        ['plain', 'x'],
      ]),
    ).toEqual({ product: { name: 'Pen', size: { code: 'S' } }, ids: ['1', '2'], plain: 'x' });
  });
});

describe('readParams', () => {
  test('query, then body, then path params; JSON bodies are wrapped under the model key', async () => {
    const params = await readParams(jsonRequest('{"name":"Pen","stock":3,"other":true}'), { id: '7' }, PRODUCT);
    expect(params).toEqual({ page: '2', name: 'Pen', stock: 3, other: true, product: { name: 'Pen', stock: 3 }, id: '7' });
  });

  test('a body that already has the key is not wrapped', async () => {
    const params = await readParams(jsonRequest('{"product":{"name":"Pen"},"name":"Other"}'), {}, PRODUCT);
    expect(params.product).toEqual({ name: 'Pen' });
  });

  test('an empty JSON body is wrapped as an empty hash', async () => {
    const params = await readParams(jsonRequest(''), {}, PRODUCT);
    expect(params.product).toEqual({});
  });

  test('unparseable JSON is a 400', async () => {
    await expect(readParams(jsonRequest('{oops'), {}, PRODUCT)).rejects.toBeInstanceOf(BadRequest);
  });

  test('multipart fields and files keep their nesting', async () => {
    const form = new FormData();
    form.append('product[name]', 'Pen');
    form.append('product[image_file]', new File([new Uint8Array([0xff, 0xd8, 0xff])], 'pen.jpg', { type: 'image/jpeg' }));
    const params = await readParams(new Request('http://backend.internal/api/products', { method: 'POST', body: form }), {}, PRODUCT);
    const product = params.product as Record<string, unknown>;
    expect(product.name).toBe('Pen');
    expect(product.image_file).toBeInstanceOf(File);
  });
});

describe('requireParam and permit (strong parameters)', () => {
  test('missing or empty root keys raise ParameterMissing', () => {
    expect(() => requireParam({}, 'product')).toThrow(ParameterMissing);
    expect(() => requireParam({ product: {} }, 'product')).toThrow(ParameterMissing);
    expect(() => requireParam({ product: '' }, 'product')).toThrow(ParameterMissing);
  });

  test('a scalar where a hash is required fails like Rails (500)', () => {
    expect(() => requireParam({ product: 'x' }, 'product')).toThrow(expect.objectContaining({ status: 500 }));
  });

  test('permit keeps listed scalars, nulls and files, and drops nested values', () => {
    const file = new File(['x'], 'a.png');
    expect(permit({ name: 'Pen', stock: null, image_file: file, sizes: { a: 1 }, tags: ['x'], price: 5 }, ['name', 'stock', 'image_file', 'sizes', 'tags'])).toEqual({
      name: 'Pen',
      stock: null,
      image_file: file,
    });
  });
});

describe('error rendering (Rails production)', () => {
  const request = (accept?: string) => new Request('http://backend.internal/api/x', accept ? { headers: { accept } } : {});

  test('a JSON body only when the caller asks for JSON', async () => {
    const json = renderException(404, request('application/json'));
    expect(json.status).toBe(404);
    expect(await json.json()).toEqual({ status: 404, error: 'Not Found' });
    for (const accept of [undefined, '*/*', 'text/html,application/json,*/*']) {
      const empty = renderException(404, request(accept));
      expect(empty.status).toBe(404);
      expect(await empty.text()).toBe('');
    }
  });

  test('rescued errors render as the controllers do', async () => {
    const missing = renderError(new ParameterMissing('product'), request());
    expect(missing.status).toBe(422);
    expect(await missing.json()).toEqual({
      message: 'Missing required parameter: product',
      errors: ['Missing required parameter: product'],
    });
    const forbidden = renderError(new NotAuthorized(), request());
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: 'Forbidden' });
    expect(renderError(new RecordNotFound(), request()).status).toBe(404);
    // Added after the port: a reason the person can act on (a picture that couldn't be uploaded).
    const refused = renderError(new Unprocessable('The picture couldn’t be uploaded.'), request('text/html'));
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ message: 'The picture couldn’t be uploaded.', errors: ['The picture couldn’t be uploaded.'] });
  });
});

describe('idListParam (the wishlist page\'s ids)', () => {
  test('reads positive whole numbers, each once, in the order given', () => {
    expect(idListParam('3,1,9', 100)).toEqual([3, 1, 9]);
    expect(idListParam(' 5 , 5,2', 100)).toEqual([5, 2]);
    expect(idListParam(['7', '8', '7'], 100)).toEqual([7, 8]);
  });

  test('leaves out anything else, and stops at the limit', () => {
    expect(idListParam('0,-1,1.5,abc,,12abc,4', 100)).toEqual([4]);
    expect(idListParam('99999999999999999999,6', 100)).toEqual([6]);
    expect(idListParam(undefined, 100)).toEqual([]);
    expect(idListParam('', 100)).toEqual([]);
    expect(idListParam('1,2,3,4', 3)).toEqual([1, 2, 3]);
  });
});
