import type { Suite, ViewName } from '../lib/types.ts';
import { del, get, post, put, rails, scenario } from './builders.ts';
import { PRODUCT as P, SIZE as S, USER as U } from './fixtures.ts';

const ORDER_TABLES: ViewName[] = ['orders', 'order_items', 'shipping_addresses', 'revenues', 'users'];

const F8 = 'F-8: an order with a product sold below cost is confirmed (201) and its loss recorded, instead of failing although it was saved.';
const F9 =
  'F-9: the server prices orders from the catalog (item prices and totals sent by the browser are ignored; a changed price, ' +
  'a missing size or color, or too little stock is refused with a message per item, and an empty cart is refused). Items ' +
  'record their size, color and pack and the product image, and revenue is the price charged less the size’s cost.';

const APPROVED =
  'Added after the port: staff’s manual (phone) orders are placed as Approved, not Pending (the customer agreed on the phone), ' +
  'so the orders recorded after the first manual order show that one as approved.';

const F18 =
  'F-18: a delivered order is final (the mobile app’s contract, M0b): any change to it is refused with 422 ' +
  '{ errors: ["This order is delivered, so it can\'t be changed."] }, and the database refuses it too, so order 2 stays delivered ' +
  '(at 179) in every orders table recorded from then on.';
const F19 =
  'F-19: a customer’s order needs a name, a valid Pakistani mobile (stored as 03XXXXXXXXX) and an address, the email being ' +
  'optional (the mobile app’s contract, M0b): an address without an email is now kept (Rails dropped it), so the shipping ' +
  'addresses recorded from create.incompleteAddress on hold one more row.';

const F20 =
  'F-20: delivery is priced from the courier’s rate card (Leopards COD tariff) by the order’s weight and the customer’s city, the ' +
  'cheapest service charged with its fuel surcharge and GST, so an order’s delivery charge and total differ from Rails’ flat ₨89. ' +
  'A delivery needs a city from the list: the scenarios now send one (as the checkout does) and no delivery charge of their own ' +
  '(one that differs from the server’s is refused); the city is stored with the shipping address.';

const legacyImage =
  'https://backend-2kr4.onrender.com/rails/active_storage/blobs/redirect/' +
  'eyJfcmFpbHMiOnsiZGF0YSI6MSwicHVyIjoiYmxvYl9pZCJ9fQ==--0000000000000000000000000000000000000000/blue-ball-pen.jpg';

// Cart items exactly as the three add-to-cart paths store them in localStorage (prices are the API's strings).
const cartItems = [
  {
    id: P.bluePen,
    product_id: P.bluePen,
    name: 'Blue Ball Pen',
    price: '50.0',
    sellingPrice: '50.0',
    image: 'https://images.example.com/pen.jpg',
    quantity: 2,
  },
  {
    id: `${P.markerSet}-${S.markerS}`,
    product_id: P.markerSet,
    name: 'Marker Set',
    price: '200.0',
    image: 'https://images.example.com/markers.png',
    quantity: 1,
    size_id: S.markerS,
    size_name: 'Small',
    size_code: 'S',
  },
  {
    id: P.sketchPad,
    product_id: P.sketchPad,
    name: 'Sketch Pad - A4',
    price: '180.0',
    originalPrice: '260.0',
    image: null,
    quantity: 1,
    sizeId: S.sketchA4,
    sizeName: 'A4',
    sizeCode: 'A4',
  },
];

const address = { name: 'Ali Customer', email: 'ali@example.com', phone: '03001234567', address: 'House 1, Street 2, Sahiwal', city: 'Sahiwal' };

const checkout = (overrides: Record<string, unknown> = {}) => ({
  userId: U.ali,
  items: cartItems,
  shippingAddress: address,
  paymentMethod: 'cod',
  deliverySlot: 'today-11:00-AM',
  subtotal: 480,
  total: 569,
  ...overrides,
});

// Payload of app/admin/orders/new/page.tsx.
const manualOrder = (shippingAddress: Record<string, unknown> | undefined, overrides: Record<string, unknown> = {}) => ({
  adminCreated: true,
  items: [{ id: P.geometryBox, name: 'Geometry Box', price: '100.0', quantity: 2, image: null }],
  shippingAddress,
  paymentMethod: 'cod',
  deliverySlot: '11:00-AM',
  subtotal: 200,
  total: 289,
  ...overrides,
});

export const orders: Suite = {
  id: 'orders',
  title: 'Order reads, checkout, manual orders and status updates',
  scenarios: [
    scenario('index.anon', 'O4', 'Orders need a token', get('/api/orders')),
    scenario('index.customer', 'O4', 'My orders: 10 newest', get(`/api/orders?userId=${U.ali}`, 'ali')),
    scenario('index.customerPage2', 'O4', 'My orders page 2', get('/api/orders?page=2', 'ali')),
    scenario('index.customerUserIdIgnored', 'O4', 'userId is ignored for customers', get(`/api/orders?userId=${U.sara}`, 'ali')),
    scenario('index.customerFiltersIgnored', 'O4', 'Filters are ignored for customers', get('/api/orders?status=delivered&startDate=2026-03-01', 'ali')),
    scenario('index.otherCustomer', 'O4', "Sara's orders", get('/api/orders', 'sara')),
    scenario('index.admin', 'AD14', 'All orders', get('/api/orders?page=1&perPage=10', 'admin')),
    scenario('index.adminPage2', 'AD14', 'Admin page 2 of 2-per-page', get('/api/orders?page=2&perPage=2', 'admin')),
    scenario('index.adminStatus', 'AD14', 'Status filter', get('/api/orders?page=1&perPage=10&status=delivered', 'admin')),
    scenario('index.adminStatusAll', 'AD14', 'status=all', get('/api/orders?status=all&perPage=3', 'admin')),
    scenario('index.adminOnTheWay', 'AD14', 'on-the-way filter', get('/api/orders?status=on-the-way', 'admin')),
    scenario('index.adminOneDay', 'AD14', 'Date range uses UTC days', get('/api/orders?page=1&perPage=10&startDate=2026-02-15&endDate=2026-02-15', 'admin')),
    scenario('index.adminNextDay', 'AD14', 'Following UTC day', get('/api/orders?startDate=2026-02-16&endDate=2026-02-16', 'admin')),
    scenario('index.adminStartOnly', 'AD14', 'Start date only', get('/api/orders?startDate=2026-03-01', 'admin')),
    scenario('index.adminEndOnly', 'AD14', 'End date only', get('/api/orders?endDate=2026-01-12', 'admin')),
    scenario('index.adminUserId', 'AD14', 'userId replaces the admin scope and its ordering', get(`/api/orders?userId=${U.sara}`, 'admin'), {
      unordered: ['$.body.orders'],
    }),
    scenario('index.adminStats', ['AD4', 'AD14'], 'Dashboard stats call', get('/api/orders?perPage=1000', 'admin')),
    scenario('index.adminRevenue', 'AD14', 'Revenue breakdown call', get('/api/orders?page=1&perPage=10000&startDate=2026-02-01&endDate=2026-02-28', 'admin')),
    scenario('index.stockManager', ['AD14', 'AD3'], 'Stock managers cannot list orders', get('/api/orders?perPage=1000', 'stockManager')),
    scenario('index.adminBadDate', 'AD14', 'Unparseable date', get('/api/orders?startDate=notadate', 'admin')),

    scenario('show.own', 'O3', 'Own order', get('/api/orders/1', 'ali')),
    scenario('show.ownNoAddress', 'O3', 'Order saved without an address', get('/api/orders/6', 'ali')),
    scenario('show.ownDeletedProduct', 'O3', 'Item of a deleted product', get('/api/orders/5', 'ali')),
    scenario('show.freeDelivery', 'O3', 'Free delivery keeps "0.0"', get('/api/orders/4', 'ali')),
    scenario('show.othersOrder', 'O3', "Another customer's order", get('/api/orders/1', 'sara')),
    scenario('show.admin', ['O3', 'AD14'], 'Admin reads any order', get('/api/orders/13', 'admin')),
    scenario('show.stockManager', ['O3', 'AD3'], 'Stock manager is forbidden', get('/api/orders/1', 'stockManager')),
    scenario('show.anon', 'O3', 'Anonymous', get('/api/orders/1')),
    scenario('show.notFound', 'O3', 'Unknown order', get('/api/orders/999', 'admin')),
    scenario('show.leadingDigits', 'O3', 'Ruby to_i: "1abc" is order 1', get('/api/orders/1abc', 'ali')),

    scenario('create.checkout', 'O2', 'Checkout with plain and sized items', post('/api/orders', checkout(), 'ali'), {
      db: ORDER_TABLES,
      capture: { checkoutOrderId: 'json:orderId' },
      candidate: { expectedDiff: `${F9} ${F20}` },
    }),
    scenario('create.confirmation', 'O3', 'Confirmation page read', get('/api/orders/{{checkoutOrderId}}', 'ali'), {
      candidate: { expectedDiff: `${F9} ${F20}` },
    }),
    scenario(
      'create.legacyImage',
      'O2',
      'Cart item still holding a Rails image URL',
      post('/api/orders', checkout({ items: [{ ...cartItems[0], image: legacyImage }], subtotal: 100, total: 189 }), 'ali'),
      { db: ['order_items'], candidate: { expectedDiff: `${F9} ${F20}` } },
    ),
    scenario('create.zeroPrice', 'O2', 'Item price 0 is rejected', post('/api/orders', checkout({ items: [{ ...cartItems[0], price: '0.0' }] }), 'ali'), {
      candidate: { expectedDiff: F9 },
    }),
    scenario('create.zeroTotal', 'O2', 'Total 0 is rejected', post('/api/orders', checkout({ total: 0 }), 'ali'), { candidate: { expectedDiff: F9 } }),
    scenario('create.anon', 'O2', 'Anonymous checkout', post('/api/orders', checkout())),
    scenario('create.noItems', 'O2', 'Order without items', post('/api/orders', checkout({ items: undefined }), 'ali'), {
      db: ['orders'],
      candidate: { expectedDiff: F9 },
    }),
    scenario('create.adminWithoutFlag', ['O2', 'AD16'], 'Admin token without adminCreated', post('/api/orders', checkout(), 'admin')),
    scenario(
      'create.manualStockManager',
      ['AD16', 'AD3'],
      'Stock manager cannot create manual orders',
      post('/api/orders', manualOrder(address), 'stockManager'),
    ),
    scenario('create.manualExistingEmail', 'AD16', 'Manual order for an existing email', post('/api/orders', manualOrder(address), 'admin'), {
      db: ORDER_TABLES,
      candidate: { expectedDiff: `${F9} ${F20}` },
    }),
    scenario(
      'create.manualNewCustomer',
      'AD16',
      'Manual order creates a guest customer',
      post(
        '/api/orders',
        manualOrder({ name: 'Phone Customer', email: '03450001111@phoneorder.local', phone: '03450001111', address: 'Farid Town', city: 'Sahiwal' }),
        'admin',
      ),
      { db: ORDER_TABLES, candidate: { expectedDiff: `${F9} ${F20}` } },
    ),
    scenario(
      'create.manualPhoneTaken',
      'AD16',
      'New email with an existing phone fails (D-12)',
      post('/api/orders', manualOrder({ name: 'Clash', email: 'clash@example.com', phone: '03001234567', address: 'Somewhere', city: 'Sahiwal' }), 'admin'),
      { db: ['orders', 'users'], candidate: { expectedDiff: `${APPROVED} ${F20}` } },
    ),
    scenario(
      'create.manualEmptyEmail',
      'AD16',
      'Empty email with a new phone fails',
      post('/api/orders', manualOrder({ name: 'No Email', email: '', phone: '03459998888', address: 'Somewhere', city: 'Sahiwal' }), 'admin'),
      { db: ['orders', 'users'], candidate: { expectedDiff: `${APPROVED} ${F20}` } },
    ),
    scenario('create.manualNoAddress', 'AD16', 'Manual order needs an address', post('/api/orders', manualOrder(undefined), 'admin')),

    scenario('update.status', 'AD15', 'Status update', put('/api/orders/1', { status: 'delivered' }, 'admin'), {
      db: ['orders'],
      candidate: { expectedDiff: `${APPROVED} ${F20}` },
    }),
    scenario(
      'update.otherFields',
      'AD15',
      'Only permitted top-level fields change',
      put('/api/orders/2', { status: 'pending', total: 500, deliverySlot: 'x' }, 'admin'),
      {
        db: ['orders'],
        candidate: { expectedDiff: `${APPROVED} ${F18} ${F20}` },
      },
    ),
    scenario('update.invalidTotal', 'AD15', 'Invalid total', put('/api/orders/3', { total: 0 }, 'admin')),
    scenario('update.blankStatus', 'AD15', 'Blank status', put('/api/orders/3', { status: '' }, 'admin')),
    scenario('update.stockManager', ['AD15', 'AD3'], 'Stock manager is forbidden', put('/api/orders/1', { status: 'pending' }, 'stockManager')),
    scenario('update.customer', 'AD15', 'Customer is unauthorized', put('/api/orders/1', { status: 'pending' }, 'ali')),
    scenario('update.anon', 'AD15', 'Anonymous', put('/api/orders/1', { status: 'pending' })),
    scenario('update.notFound', 'AD15', 'Unknown order', put('/api/orders/999', { status: 'pending' }, 'admin')),
    scenario('update.readBack', 'AD15', 'Updated order', get('/api/orders/1', 'admin')),

    scenario('revenues.afterOrders', 'AD17', 'Monthly revenue after new orders', rails(get('/api/revenues', 'admin')), {
      unordered: ['$.body'],
      candidate: { expectedDiff: F9 },
    }),
    scenario(
      'create.incompleteAddress',
      'O2',
      'Address without email: Rails keeps the order and drops the address',
      post('/api/orders', checkout({ shippingAddress: { ...address, email: '' } }), 'ali'),
      { db: ['orders', 'shipping_addresses'], candidate: { expectedDiff: `${APPROVED} ${F18} ${F19} ${F20}` } },
    ),
    scenario(
      'create.manualByPhone',
      'AD16',
      'Manual order without email matches by phone',
      post('/api/orders', manualOrder({ name: 'Sara', phone: '03007654321', address: 'Flat 5, Gulberg, Lahore', city: 'Lahore' }), 'admin'),
      { db: ['orders', 'users', 'shipping_addresses'], candidate: { expectedDiff: `${APPROVED} ${F18} ${F19} ${F20}` } },
    ),
    // D-14: revenue rows are written after the order is saved; a product sold below cost fails that
    // step, so the customer gets an error although the order (and the earlier rows) were saved.
    scenario('belowCost.setup', 'AD6', 'Purchasing price above the selling price', put(`/api/products/${P.eraser}`, { purchasing_price: 25 }, 'admin')),
    scenario(
      'create.belowCost',
      'O2',
      'Order with a product sold below cost (D-14)',
      post(
        '/api/orders',
        checkout({
          items: [cartItems[0], { id: P.eraser, name: 'Eraser', price: '20.0', image: null, quantity: 1 }],
          subtotal: 120,
          total: 209,
        }),
        'ali',
      ),
      { db: ['orders', 'order_items', 'shipping_addresses', 'revenues'], candidate: { expectedDiff: `${F8} ${F18} ${F19} ${F20}` } },
    ),
    scenario('rails.destroy', 'O3', 'Orders cannot be deleted', rails(del('/api/orders/1', 'admin')), {
      candidate: { skip: 'No delete action exists; Rails answers 404 for the route.' },
    }),
  ],
};
