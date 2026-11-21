const currentAdmin = jest.fn();
jest.mock('@/lib/server/backend/auth', () => ({
  Authentication: jest.fn().mockImplementation(() => ({ currentAdmin })),
}));

import { asksPastCap, capPerPage, PUBLIC_MAX_PER_PAGE } from '../page-size';

const request = (authorization?: string) => new Request('https://www.example.com/api/products', { headers: authorization ? { authorization } : {} });

beforeEach(() => currentAdmin.mockReset());

describe('asksPastCap', () => {
  test('reads perPage as the backend does (Ruby to_i), any value past 100 counts', () => {
    expect(PUBLIC_MAX_PER_PAGE).toBe(100);
    expect(asksPastCap([])).toBe(false);
    expect(asksPastCap(['100'])).toBe(false);
    expect(asksPastCap(['101'])).toBe(true);
    expect(asksPastCap(['1_000'])).toBe(true);
    expect(asksPastCap(['150abc'])).toBe(true);
    expect(asksPastCap([' 1000'])).toBe(true);
    expect(asksPastCap(['abc', '1e3', '-500', '0'])).toBe(false);
    expect(asksPastCap(['20', '1000'])).toBe(true);
  });
});

describe('capPerPage', () => {
  test('a page of 100 or fewer is left alone, without checking the token', async () => {
    const params = new URLSearchParams('page=2&perPage=20&search=pen');
    expect(await capPerPage(request(), params)).toBe(false);
    expect(params.toString()).toBe('page=2&perPage=20&search=pen');
    expect(currentAdmin).not.toHaveBeenCalled();
  });

  test('without an admin token, every perPage value becomes 100', async () => {
    currentAdmin.mockResolvedValue(null);
    const params = new URLSearchParams('perPage=20&perPage=1000&category=Pens');
    expect(await capPerPage(request('Bearer customer-token'), params)).toBe(true);
    expect(params.getAll('perPage')).toEqual(['100']);
    expect(params.get('category')).toBe('Pens');
  });

  test("an active admin's token keeps the size asked for", async () => {
    currentAdmin.mockResolvedValue({ id: 1, active: true });
    const params = new URLSearchParams('perPage=10000');
    expect(await capPerPage(request('Bearer admin-token'), params)).toBe(false);
    expect(params.get('perPage')).toBe('10000');
  });
});
