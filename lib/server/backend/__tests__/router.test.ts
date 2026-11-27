import { dispatch } from '../router';

// Routes that answer before touching the database: /orders without a token is a 401.
const request = (method: string, path: string) => new Request(`http://backend.internal/api${path}`, { method, headers: { accept: 'application/json' } });

describe('dispatch', () => {
  test('HEAD runs the GET route and answers without a body, as Rack::Head did', async () => {
    const get = await dispatch(request('GET', '/orders'));
    const head = await dispatch(request('HEAD', '/orders'));
    expect(get.status).toBe(401);
    expect(await get.json()).toEqual({ error: 'Unauthorized' });
    expect(head.status).toBe(401);
    expect(head.headers.get('content-type')).toBe(get.headers.get('content-type'));
    expect(await head.text()).toBe('');
  });

  test('an unknown path is a 404 for HEAD as for GET', async () => {
    expect((await dispatch(request('GET', '/nothing-here'))).status).toBe(404);
    expect((await dispatch(request('HEAD', '/nothing-here'))).status).toBe(404);
  });

  test("the admin's order details need an admin token", async () => {
    const response = await dispatch(request('GET', '/orders/1/details'));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
  });

  test('a method the path has no route for is a 404', async () => {
    const response = await dispatch(request('DELETE', '/orders'));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ status: 404, error: 'Not Found' });
  });

  // Guest checkout (added after the port): these answers come before any database access.
  const postOrder = (body: unknown) =>
    dispatch(
      new Request('http://backend.internal/api/orders', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );

  test('without a session, an order is still refused unless it is explicitly a guest order', async () => {
    const plain = await postOrder({ items: [{ id: 1, quantity: 1 }], shippingAddress: { name: 'Ali', phone: '03001234567', address: 'House 1, Street 2' } });
    expect(plain.status).toBe(401);
    expect(await plain.json()).toEqual({ error: 'Unauthorized' });
    expect((await postOrder({ guest: 'true', items: [] })).status).toBe(401);
  });

  test("a guest order's missing or invalid details are refused with their messages", async () => {
    const response = await postOrder({
      guest: true,
      items: [{ id: 1, quantity: 1 }],
      shippingAddress: { name: '', phone: '12345', email: 'x', address: 'Short' },
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      message: expect.any(String),
      errors: [
        'Please enter your full name.',
        'Please enter a valid Pakistani mobile number, like 0300 1234567.',
        'Please enter a valid email address, or leave it empty.',
        'Please choose your city from the list.',
        'Please enter your full address: house number, street, area and a nearby landmark.',
        'Please choose a delivery time slot.',
        'Cash on delivery is the only payment method for now.',
      ],
    });
    const noAddress = await postOrder({ guest: true, paymentMethod: 'cod', deliverySlot: 'today-11:00-AM' });
    expect((await noAddress.json()).errors).toHaveLength(4);
  });

  test('a guest order link without a well-formed token is a 404, before any lookup', async () => {
    const response = await dispatch(
      new Request('http://backend.internal/api/orders/1/guest', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '{"token":"nope"}',
      }),
    );
    expect(response.status).toBe(404);
  });
});
