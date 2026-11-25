import {
  adminOrderDetailJson,
  categoryJson,
  orderJson,
  productJson,
  railsIso8601,
  railsJsonTime,
  sizeRecordJson,
  type OrderDetailRow,
  type OrderRow,
  type ProductRow,
  type SizeRow,
} from '../serializers';

// Decimals arrive from the Data API as JSON numbers; Rails rendered BigDecimal as strings.
const product: ProductRow = {
  id: 5,
  original_id: null,
  category_id: 1,
  name: 'Marker Set',
  slug: 'marker-set',
  description: null,
  image: null,
  image_file_url: null,
  image_file_public_id: null,
  stock: 3,
  featured: false,
  selling_price: 250,
  purchasing_price: 180.5,
  discounted_price: null,
  base_price: null,
  track_stock_quantity: true,
  has_sizes: true,
  default_size_id: 1,
  category_name: 'Stationery',
  category_ref: 1,
  effective_price: 200,
  has_discount: false,
  discount_percentage: null,
  savings_amount: null,
  sizes_active: true,
  min_price: 200,
  max_price: 250,
  in_stock: true,
  colors: [],
  sell_single: true,
  sell_pack: false,
  pack_size: null,
  pack_price: null,
  pack_discounted_price: null,
  pack_effective_price: null,
  pack_has_discount: false,
  status: 'published',
  color_disclaimer: false,
  rate_changes_frequently: false,
  brand_id: null,
  brand_name: null,
  brand_slug: null,
  discount_percent: null,
  pack_discount_percent: null,
  pack_mode: 'pack',
};

const size: SizeRow = {
  id: 1,
  product_id: 5,
  size_name: 'Small',
  size_code: 'S',
  price: 200,
  selling_price: 200,
  purchasing_price: 150,
  discounted_price: null,
  stock: 0,
  sku: 'MS-S',
  status: 'active',
  position: 1,
  created_at: '2026-01-02T13:01:00',
  updated_at: '2026-09-25T10:11:12.345678',
  effective_price: 200,
  has_discount: false,
  discount_percentage: null,
  savings_amount: null,
};

describe('productJson', () => {
  test('decimals as Ruby strings, no-discount fields as integer 0, fallback image, price range', () => {
    expect(productJson(product, undefined, true)).toEqual({
      id: 5,
      name: 'Marker Set',
      slug: 'marker-set',
      price: '200.0',
      sellingPrice: '250.0',
      discountedPrice: null,
      hasDiscount: false,
      discountPercentage: 0,
      savingsAmount: 0,
      categoryId: 1,
      category: 'Stationery',
      description: null,
      image: '/products/marker-set.jpg',
      stock: 3,
      featured: false,
      purchasingPrice: '180.5',
      trackStockQuantity: true,
      hasSizes: true,
      priceRange: 'Rs.200.0 - Rs.250.0',
      inStock: true,
    });
  });

  test('the cost of a product and its sizes only for admins', () => {
    expect(productJson(product)).not.toHaveProperty('purchasingPrice');
    expect(productJson(product, [size]).sizes).toEqual([expect.not.objectContaining({ purchasingPrice: expect.anything() })]);
    const admin = productJson(product, [size], true);
    expect(admin.purchasingPrice).toBe('180.5');
    expect((admin.sizes as Array<Record<string, unknown>>)[0]).toHaveProperty('purchasingPrice');
  });

  test('colors and pack selling only on products that use them', () => {
    const pencil = {
      ...product,
      has_sizes: false,
      sizes_active: false,
      colors: [{ name: 'Red', hex: '#D32F2F' }],
      sell_pack: true,
      pack_size: 10,
      pack_price: 180,
    };
    expect(productJson(pencil)).toMatchObject({
      colors: [{ name: 'Red', hex: '#D32F2F' }],
      sellSingle: true,
      sellPack: true,
      packSize: 10,
      packPrice: '180.0',
    });
    const packsOnly = productJson({ ...pencil, colors: [], sell_single: false });
    expect(packsOnly).not.toHaveProperty('colors');
    expect(packsOnly).not.toHaveProperty('colorDisclaimer');
    expect(packsOnly).toMatchObject({ sellSingle: false, sellPack: true });
    // Pack settings kept while packs are off stay out of the response.
    expect(productJson({ ...product, pack_size: 10, pack_price: 180 })).not.toHaveProperty('packSize');
  });

  test('the color disclaimer setting goes with the colors', () => {
    const chart = {
      ...product,
      colors: [
        { name: 'Pink', hex: '#F48FB1' },
        { name: 'Blue', hex: '#1565C0' },
      ],
    };
    expect(productJson({ ...chart, color_disclaimer: true })).toMatchObject({ colorDisclaimer: true });
    expect(productJson({ ...chart, color_disclaimer: false })).toMatchObject({ colorDisclaimer: false });
    expect(productJson(chart)).toMatchObject({ colorDisclaimer: false });
    // Without colors the product keeps the Rails shape, whatever the stored setting.
    expect(productJson({ ...product, color_disclaimer: true })).not.toHaveProperty('colorDisclaimer');
  });

  test('rate changes frequently goes to admins only, and only when it is on', () => {
    expect(productJson({ ...product, rate_changes_frequently: true }, undefined, true)).toMatchObject({ rateChangesFrequently: true });
    expect(productJson({ ...product, rate_changes_frequently: false }, undefined, true)).not.toHaveProperty('rateChangesFrequently');
    expect(productJson({ ...product, rate_changes_frequently: true })).not.toHaveProperty('rateChangesFrequently');
    expect(productJson(product, undefined, true)).not.toHaveProperty('rateChangesFrequently');
  });

  test('status only on drafts, so published products keep the Rails shape', () => {
    expect(productJson(product)).not.toHaveProperty('status');
    expect(productJson({ ...product, status: 'draft' })).toMatchObject({ status: 'draft' });
  });

  test('sizes only when requested, with the default flagged', () => {
    const json = productJson({ ...product, discount_percentage: 20, savings_amount: 50, has_discount: true }, [size]);
    expect(json.discountPercentage).toBe('20.0');
    expect(json.savingsAmount).toBe('50.0');
    expect(json.sizes).toEqual([expect.objectContaining({ id: 1, price: '200.0', inStock: false, isDefault: true, discountPercentage: 0 })]);
  });

  test('a size of a product that does not track stock is in stock at 0 pieces', () => {
    expect(productJson({ ...product, track_stock_quantity: false }, [size]).sizes).toEqual([expect.objectContaining({ stock: 0, inStock: true })]);
  });
});

describe('record and order JSON', () => {
  test('size records keep snake_case and millisecond UTC times', () => {
    expect(sizeRecordJson(size)).toMatchObject({
      price: '200.0',
      selling_price: '200.0',
      created_at: '2026-01-02T13:01:00.000Z',
      updated_at: '2026-09-25T10:11:12.345Z',
    });
    expect(railsJsonTime('2026-01-02 13:01:00.5')).toBe('2026-01-02T13:01:00.500Z');
    expect(railsIso8601('2026-01-02T13:01:00.123456')).toBe('2026-01-02T13:01:00Z');
  });

  test('order ids are strings, totals floats, subtotals decimal strings', () => {
    const order: OrderRow = {
      id: 12,
      user_id: 1,
      status: 'pending',
      payment_method: 'cod',
      delivery_slot: 'today-11:00-AM',
      subtotal: 480,
      delivery_charges: 0,
      total: 480,
      created_at: '2026-02-15T23:59:59.999',
      instructions: null,
      users: { phone_number: '03001234567' },
      order_items: [
        { id: 31, product_id: 6, name: 'Sketch Pad', price: 180, image: null, quantity: 1 },
        { id: 30, product_id: 1, name: 'Pen', price: 50, image: 'x.jpg', quantity: 2 },
      ],
      shipping_addresses: [],
    };
    expect(orderJson(order)).toEqual({
      id: '12',
      userId: 1,
      userPhoneNumber: '03001234567',
      items: [
        { id: 1, name: 'Pen', price: 50, image: 'x.jpg', quantity: 2 },
        { id: 6, name: 'Sketch Pad', price: 180, image: null, quantity: 1 },
      ],
      shippingAddress: null,
      paymentMethod: 'cod',
      deliverySlot: 'today-11:00-AM',
      subtotal: '480.0',
      deliveryCharges: '0.0',
      total: 480,
      createdAt: '2026-02-15T23:59:59Z',
      status: 'pending',
    });
  });

  test('categories: original_id first, then the fallback image path', () => {
    expect(categoryJson({ id: 4, original_id: 44, name: 'Legacy Category', description: null, image_url: null })).toEqual({
      id: 44,
      name: 'Legacy Category',
      description: null,
      image: '/categories/legacy-category.jpg',
    });
  });
});

describe('adminOrderDetailJson', () => {
  const order: OrderDetailRow = {
    id: 42,
    user_id: 7,
    status: 'pending',
    payment_method: 'cod',
    delivery_slot: 'today-11:00-AM',
    subtotal: 1050,
    delivery_charges: 89,
    total: 1139,
    created_at: '2026-09-30T05:00:00.123456',
    instructions: null,
    updated_at: '2026-09-30T06:30:00',
    delivery_latitude: null,
    delivery_longitude: null,
    delivery_distance_km: null,
    users: { name: 'Ali Customer', email: 'ali@example.com', phone_number: '03001234567', address: 'Home', created_at: '2026-01-01T09:00:00' },
    order_items: [
      {
        id: 2,
        product_id: 5,
        product_size_id: 1,
        name: 'Pencil (Small, Pack of 10, Blue)',
        price: 450,
        image: null,
        quantity: 2,
        pack_size: 10,
        size_name: 'Small',
        color: 'Blue',
        original_price: 500,
        sku: 'PEN-S',
      },
      {
        id: 1,
        product_id: 999,
        product_size_id: null,
        name: 'Discontinued Pen',
        price: '150.00',
        image: 'https://example.com/pen.jpg',
        quantity: 1,
        pack_size: null,
        size_name: null,
        color: null,
        original_price: null,
        sku: null,
      },
    ],
    shipping_addresses: [{ id: 3, name: 'Ali', email: 'ali@example.com', phone: '0300', address: '7 Lane', city: 'Sahiwal', zip_code: null }],
  };
  const products = new Map([[5, { id: 5, slug: 'pencil', image: null, image_file_url: 'https://res.cloudinary.com/x/pencil.jpg', deleted_at: null }]]);

  test('shows what the order recorded, item by item', () => {
    const json = adminOrderDetailJson(order, products);
    expect(json).toMatchObject({
      id: 42,
      status: 'pending',
      paymentMethod: 'cod',
      deliverySlot: 'today-11:00-AM',
      createdAt: '2026-09-30T05:00:00Z',
      updatedAt: '2026-09-30T06:30:00Z',
      subtotal: 1050,
      deliveryCharges: 89,
      total: 1139,
      itemCount: 3,
      pieceCount: 21,
      customer: { id: 7, name: 'Ali Customer', email: 'ali@example.com', phone: '03001234567', address: 'Home', customerSince: '2026-01-01T09:00:00Z' },
      shippingAddress: { name: 'Ali', email: 'ali@example.com', phone: '0300', address: '7 Lane', city: 'Sahiwal', zipCode: null },
    });
    // Items in the order they were added.
    expect(json.items.map((item) => item.id)).toEqual([1, 2]);
    expect(json.items[1]).toEqual({
      id: 2,
      productId: 5,
      name: 'Pencil (Small, Pack of 10, Blue)',
      baseName: 'Pencil',
      sizeName: 'Small',
      color: 'Blue',
      purchase: 'pack',
      packSize: 10,
      quantity: 2,
      pieces: 20,
      unitPrice: 450,
      originalPrice: 500,
      lineTotal: 900,
      sku: 'PEN-S',
      // No picture was recorded: the product's current one.
      image: 'https://res.cloudinary.com/x/pencil.jpg',
      product: { exists: true, archived: false, slug: 'pencil' },
    });
    expect(json.items[0]).toMatchObject({
      baseName: 'Discontinued Pen',
      purchase: 'single',
      pieces: 1,
      unitPrice: 150,
      originalPrice: null,
      lineTotal: 150,
      image: 'https://example.com/pen.jpg',
      product: { exists: false, archived: false, slug: null },
    });
  });

  test('the discount comes only from recorded prices before discount', () => {
    expect(adminOrderDetailJson(order, products).discount).toBe(100);
    const older = { ...order, order_items: order.order_items.map((item) => ({ ...item, original_price: null })) };
    expect(adminOrderDetailJson(older, products).discount).toBeNull();
  });

  test('an archived product, a missing address and a missing account', () => {
    const archived = new Map([[5, { ...products.get(5)!, deleted_at: '2026-09-30T08:00:00' }]]);
    const json = adminOrderDetailJson({ ...order, shipping_addresses: [], users: null }, archived);
    expect(json.items[1].product).toEqual({ exists: true, archived: true, slug: 'pencil' });
    expect(json.shippingAddress).toBeNull();
    expect(json.customer).toBeNull();
  });

  test('an account the customer closed says when; an open one has no closedAt', () => {
    expect(adminOrderDetailJson(order, products).customer).not.toHaveProperty('closedAt');
    const closed = {
      ...order,
      users: { ...order.users!, email: 'disabled-7-0a1b2c3d4e5f@accounts.example.com', phone_number: null, disabled_at: '2026-11-23T10:00:00' },
    };
    const json = adminOrderDetailJson(closed, products);
    expect(json.customer).toEqual({
      id: 7,
      name: 'Ali Customer',
      email: 'disabled-7-0a1b2c3d4e5f@accounts.example.com',
      phone: null,
      address: 'Home',
      customerSince: '2026-01-01T09:00:00Z',
      closedAt: '2026-11-23T10:00:00Z',
    });
    // The order keeps the details given with it.
    expect(json.shippingAddress).toMatchObject({ name: 'Ali', email: 'ali@example.com', phone: '0300' });
  });
});

describe('guest orders and delivery pins (added after the port)', () => {
  const guestOrder: OrderDetailRow = {
    id: 50,
    user_id: null,
    status: 'pending',
    payment_method: 'cod',
    delivery_slot: 'today-11:00-AM',
    subtotal: 200,
    delivery_charges: 110,
    total: 310,
    created_at: '2026-10-07T05:00:00',
    instructions: null,
    updated_at: '2026-10-07T05:00:00',
    delivery_latitude: '30.676610',
    delivery_longitude: '73.082330',
    delivery_distance_km: '6.31',
    users: null,
    order_items: [],
    shipping_addresses: [{ id: 9, name: 'Walk In', email: null, phone: '03009998887', address: 'House 4, Street 9, Farid Town', city: null, zip_code: null }],
  };

  test("the admin's details mark a guest and carry the delivery pin", () => {
    const json = adminOrderDetailJson(guestOrder, new Map());
    expect(json).toMatchObject({
      guest: true,
      customer: null,
      shippingAddress: { name: 'Walk In', email: null, phone: '03009998887', address: 'House 4, Street 9, Farid Town' },
      deliveryLocation: { latitude: 30.67661, longitude: 73.08233, distanceKm: 6.31 },
    });
  });

  test('orderJson adds `guest` only to a guest order, so every other order keeps its shape', () => {
    const base = {
      id: 1,
      status: 'pending',
      payment_method: 'cod',
      delivery_slot: 'x',
      subtotal: '10.0',
      delivery_charges: '89.0',
      total: '99.0',
      created_at: '2026-10-07T05:00:00',
      instructions: null,
      users: null,
      order_items: [],
      shipping_addresses: [],
    };
    expect(orderJson({ ...base, user_id: 3 })).not.toHaveProperty('guest');
    expect(orderJson({ ...base, user_id: null })).toMatchObject({ guest: true, userId: null });
  });
});

describe('order instructions (added after the port)', () => {
  const base = {
    id: 1,
    user_id: 3,
    status: 'pending',
    payment_method: 'cod',
    delivery_slot: 'x',
    subtotal: '10.0',
    delivery_charges: '89.0',
    total: '99.0',
    created_at: '2026-10-11T05:00:00',
    users: null,
    order_items: [],
    shipping_addresses: [],
  };

  test('orderJson has them only when given, so older orders keep their shape', () => {
    expect(orderJson({ ...base, instructions: null })).not.toHaveProperty('instructions');
    const note = 'Call before coming.\n<b>Gate 2</b>';
    expect(orderJson({ ...base, instructions: note })).toMatchObject({ instructions: note });
  });

  test("the admin's order details always say, as the text was stored", () => {
    const detail = { ...base, updated_at: base.created_at, delivery_latitude: null, delivery_longitude: null, delivery_distance_km: null } as const;
    expect(adminOrderDetailJson({ ...detail, instructions: null }, new Map()).instructions).toBeNull();
    expect(adminOrderDetailJson({ ...detail, instructions: 'Leave it at the shop next door' }, new Map()).instructions).toBe('Leave it at the shop next door');
  });
});

describe('brands (added after the port)', () => {
  test('a product without a brand keeps the Rails shape; one with a brand names it', () => {
    expect(productJson(product)).not.toHaveProperty('brand');
    expect(productJson({ ...product, brand_id: 4, brand_name: 'Dollar', brand_slug: 'dollar' }).brand).toEqual({ id: 4, name: 'Dollar', slug: 'dollar' });
  });
});

describe('bill rounding (added after the port)', () => {
  const base = {
    id: 1,
    user_id: 3,
    status: 'pending',
    payment_method: 'cod',
    delivery_slot: 'x',
    subtotal: '256.50',
    delivery_charges: '89.00',
    total: '346.00',
    created_at: '2026-11-15T05:00:00',
    instructions: null,
    users: null,
    shipping_addresses: [],
    order_items: [{ id: 1, product_id: 5, name: 'Pen', price: '85.50', image: null, quantity: 3 }],
  };

  test('orderJson has the rounding adjustment only when the total was rounded, so older orders keep their shape', () => {
    expect(orderJson({ ...base, subtotal: '256.00', total: '345.00', rounding_adjustment: '0.00' })).not.toHaveProperty('roundingAdjustment');
    expect(orderJson({ ...base, subtotal: '256.00', total: '345.00' })).not.toHaveProperty('roundingAdjustment');
    expect(orderJson({ ...base, rounding_adjustment: '0.50' })).toMatchObject({
      subtotal: '256.5',
      deliveryCharges: '89.0',
      roundingAdjustment: 0.5,
      total: 346,
    });
    expect(orderJson({ ...base, rounding_adjustment: '-0.30' })).toMatchObject({ roundingAdjustment: -0.3 });
  });

  test("the admin's order details always carry it, and line totals to the paisa", () => {
    const detail = {
      ...base,
      updated_at: base.created_at,
      delivery_latitude: null,
      delivery_longitude: null,
      delivery_distance_km: null,
      order_items: [
        {
          id: 1,
          product_id: 5,
          product_size_id: null,
          name: 'Eraser (Bulk)',
          price: '7.60',
          image: null,
          quantity: 12,
          pack_size: null,
          size_name: null,
          color: null,
          original_price: '8.00',
          sku: null,
        },
        {
          id: 2,
          product_id: 6,
          product_size_id: null,
          name: 'Clip',
          price: '0.10',
          image: null,
          quantity: 3,
          pack_size: null,
          size_name: null,
          color: null,
          original_price: '0.20',
          sku: null,
        },
      ],
    };
    const json = adminOrderDetailJson({ ...detail, rounding_adjustment: '0.50' }, new Map());
    expect(json).toMatchObject({ roundingAdjustment: 0.5, total: 346 });
    expect(json.items.map((item) => item.lineTotal)).toEqual([91.2, 0.3]);
    expect(json.discount).toBe(5.1); // 0.40 × 12 + 0.10 × 3
    expect(adminOrderDetailJson({ ...detail }, new Map()).roundingAdjustment).toBe(0);
  });
});
