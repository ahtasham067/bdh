import { fetchSuggestions, NO_SUGGESTIONS, readSuggestions, suggestionsUrl } from '../search-suggestions';

const answer = {
  success: true,
  products: [{ id: 1, name: 'Blue Ball Pen', slug: 'blue-ball-pen' }],
  brands: [{ name: 'Dollar', slug: 'dollar', productCount: 3, categories: ['Stationery'] }],
};

function respond(body: unknown): typeof fetch {
  return jest.fn(async () => ({ json: async () => body }) as Response);
}

describe('suggestionsUrl', () => {
  it('encodes the search and keeps the scope', () => {
    expect(suggestionsUrl('pen & ink', '&category=Art%20Supplies')).toBe('/api/products/search?q=pen%20%26%20ink&limit=8&category=Art%20Supplies');
  });
});

describe('readSuggestions', () => {
  it('reads products and brands', () => {
    expect(readSuggestions(answer)).toEqual({ products: answer.products, brands: answer.brands });
  });

  it('gives none for an unsuccessful or odd answer', () => {
    expect(readSuggestions({ success: false, products: [] })).toBe(NO_SUGGESTIONS);
    expect(readSuggestions({ success: true })).toBe(NO_SUGGESTIONS);
    expect(readSuggestions(null)).toBe(NO_SUGGESTIONS);
  });

  it('treats a missing brand list as none', () => {
    expect(readSuggestions({ success: true, products: [] })).toEqual({ products: [], brands: [] });
  });
});

describe('fetchSuggestions', () => {
  it('passes the signal and answers the suggestions', async () => {
    const fetcher = respond(answer);
    const controller = new AbortController();
    await expect(fetchSuggestions('pen', '', controller.signal, fetcher)).resolves.toEqual({
      products: answer.products,
      brands: answer.brands,
    });
    expect(fetcher).toHaveBeenCalledWith('/api/products/search?q=pen&limit=8', { signal: controller.signal });
  });

  it('answers null, not an error, for a search cancelled before it was sent', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = jest.fn(async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }) as unknown as typeof fetch;
    await expect(fetchSuggestions('pen', '', controller.signal, fetcher)).resolves.toBeNull();
  });

  it('answers null when the answer comes back after a newer search cancelled it', async () => {
    const controller = new AbortController();
    const fetcher = jest.fn(async () => {
      controller.abort();
      return { json: async () => answer } as Response;
    }) as unknown as typeof fetch;
    await expect(fetchSuggestions('pe', '', controller.signal, fetcher)).resolves.toBeNull();
  });

  it('still throws a real failure', async () => {
    const fetcher = jest.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(fetchSuggestions('pen', '', new AbortController().signal, fetcher)).rejects.toThrow('Failed to fetch');
  });
});
