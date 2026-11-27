import {
  effectiveDiscount,
  EMPTY_SELLING,
  emptyProductForm,
  formFromProduct,
  newSize,
  productFormFields,
  productFormProblems,
  sellingProblems,
  stockAndPricesSummary,
  type ProductFormState,
} from '../product-form';

const fields = (form: ProductFormState) => Object.fromEntries(productFormFields(form));

test('loads a product without sizes, with a discount only when it is one', () => {
  const form = formFromProduct(
    {
      name: 'Pencil',
      status: 'draft',
      stock: 15,
      purchasingPrice: '12.0',
      sellingPrice: '20.0',
      discountedPrice: '0.0',
      hasDiscount: false,
      sellSingle: true,
      sellPack: true,
      packSize: 10,
      packPrice: '170.0',
      packSellingPrice: '180.0',
      packHasDiscount: true,
    },
    '1',
  );
  expect(form).toMatchObject({ name: 'Pencil', status: 'draft', hasSizes: false, stock: '15', cost: '12' });
  expect(form.selling).toEqual({
    ...EMPTY_SELLING,
    sellSingle: true,
    price: '20',
    discount: '',
    sellPack: true,
    packSize: '10',
    packPrice: '180',
    packDiscount: '170',
  });
});

test('loads sizes with their own units, and marks the first as default when none is', () => {
  const form = formFromProduct(
    {
      name: 'Marker',
      sizes: [
        {
          id: 3,
          sizeName: 'Small',
          sizeCode: 'Small',
          sku: null,
          status: 'active',
          stock: 4,
          sellingPrice: '50.0',
          discountedPrice: '45.0',
          hasDiscount: true,
        },
        {
          id: 4,
          sizeName: 'Medium',
          sizeCode: 'M',
          status: 'inactive',
          stock: 25,
          sellSingle: false,
          sellPack: true,
          packSize: 12,
          packPrice: '700.0',
          packSellingPrice: '700.0',
          packHasDiscount: false,
        },
      ],
    },
    '2',
  );
  expect(form.hasSizes).toBe(true);
  expect(
    form.sizes.map(({ id, name, code, active, isDefault, stock, price, discount, sellSingle, sellPack, packSize, packPrice, packDiscount }) => ({
      id,
      name,
      code,
      active,
      isDefault,
      stock,
      price,
      discount,
      sellSingle,
      sellPack,
      packSize,
      packPrice,
      packDiscount,
    })),
  ).toEqual([
    {
      id: 3,
      name: 'Small',
      code: '',
      active: true,
      isDefault: true,
      stock: '4',
      price: '50',
      discount: '45',
      sellSingle: true,
      sellPack: false,
      packSize: '',
      packPrice: '',
      packDiscount: '',
    },
    {
      id: 4,
      name: 'Medium',
      code: 'M',
      active: false,
      isDefault: false,
      stock: '25',
      price: '',
      discount: '',
      sellSingle: false,
      sellPack: true,
      packSize: '12',
      packPrice: '700',
      packDiscount: '',
    },
  ]);
});

test('checks selling like the server', () => {
  expect(sellingProblems({ ...EMPTY_SELLING, sellSingle: false })).toEqual(['choose at least one way to sell it: single pieces or packs']);
  expect(sellingProblems({ ...EMPTY_SELLING, price: '20', discount: '0' })).toEqual([]);
  expect(sellingProblems({ ...EMPTY_SELLING, price: '20', discount: '25' })).toEqual([
    'the single piece discounted price must be less than the single piece price',
  ]);
  expect(sellingProblems({ ...EMPTY_SELLING, sellSingle: false, price: '', discount: '99', sellPack: true, packSize: '1.5', packPrice: '' })).toEqual([
    'a pack must hold a whole number of at least 2 pieces',
    'enter the pack price',
  ]);
});

test('lists every problem of the form, and the sizes that have one', () => {
  const small = { ...newSize(true), name: 'Small', stock: '5', price: '20' };
  const broken = { ...newSize(), name: 'small', stock: '-1', price: '10', discount: '12', sellPack: true, packSize: '10', packPrice: '' };
  const form: ProductFormState = { ...emptyProductForm('1'), name: 'Marker', hasSizes: true, sizes: [small, broken] };
  const { messages, sizeKeys } = productFormProblems(form);
  expect(messages).toEqual([
    'Size "small": another size has the same name.',
    'Size "small": the stock must be a whole number of 0 or more pieces.',
    'Size "small": the single piece discounted price must be less than the single piece price.',
    'Size "small": enter the pack price.',
  ]);
  expect([...sizeKeys]).toEqual([broken.key]);
  expect(productFormProblems({ ...emptyProductForm(''), hasSizes: false }).messages).toEqual([
    'Enter the product name.',
    'Choose a category.',
    'Enter the stock (0 or more pieces).',
    'Enter the single piece price.',
  ]);
});

test('sends a product without sizes with its own selling, and no sizes', () => {
  const form: ProductFormState = {
    ...emptyProductForm('3'),
    name: ' Pencil ',
    stock: '15',
    cost: '',
    selling: { ...EMPTY_SELLING, sellSingle: true, price: '20', discount: '', sellPack: true, packSize: '10', packPrice: '1,800', packDiscount: '0' },
  };
  expect(fields(form)).toEqual({
    'product[name]': 'Pencil',
    'product[category_id]': '3',
    'product[brand_id]': '',
    'product[description]': '',
    'product[status]': 'published',
    'product[featured]': 'false',
    'product[rate_changes_frequently]': 'false',
    'product[track_stock_quantity]': 'true',
    'product[colors]': '[]',
    'product[color_disclaimer]': 'false',
    'product[stock]': '15',
    'product[purchasing_price]': '0',
    'product[sell_single]': 'true',
    'product[selling_price]': '20',
    'product[discounted_price]': '',
    'product[discount_percent]': '',
    'product[sell_pack]': 'true',
    'product[pack_mode]': 'pack',
    'product[pack_size]': '10',
    'product[pack_weight_grams]': '',
    'product[pack_price]': '1800',
    'product[pack_discounted_price]': '0',
    'product[pack_discount_percent]': '',
    'product[sizes]': '[]',
    'product[weight_grams]': '',
  });
});

test('a percentage off: sent instead of a discounted price, checked, loaded back, and shown as the price it gives', () => {
  const selling = {
    ...EMPTY_SELLING,
    price: '200',
    discountMode: 'percent' as const,
    discountPercent: '15',
    sellPack: true,
    packSize: '12',
    packPrice: '1800',
    packDiscountMode: 'percent' as const,
    packDiscountPercent: '12.5',
  };
  const form: ProductFormState = { ...emptyProductForm('3'), name: 'Pencil box', stock: '50', selling };
  const sent = fields(form);
  expect(sent['product[discount_percent]']).toBe('15');
  expect(sent['product[discounted_price]']).toBe('');
  expect(sent['product[pack_discount_percent]']).toBe('12.5');
  expect(sent['product[pack_discounted_price]']).toBe('');
  expect(productFormProblems(form).messages).toEqual([]);
  expect(effectiveDiscount('200', '', 'percent', '15')).toBe('170');
  expect(effectiveDiscount('200', '150', 'price', '')).toBe('150');
  expect(stockAndPricesSummary({ ...selling, stock: '50' }, true)).toBe('50 pieces · single ₨170 (was ₨200) · pack of 12 ₨1,575 (was ₨1,800)');

  expect(productFormProblems({ ...form, selling: { ...selling, discountPercent: '100' } }).messages).toEqual([
    'The single piece % off must be more than 0 and less than 100.',
  ]);
  expect(productFormProblems({ ...form, selling: { ...selling, packDiscountPercent: '12.345' } }).messages).toEqual([
    'The pack % off can have at most 2 decimal places.',
  ]);

  const loaded = formFromProduct(
    {
      name: 'Pencil box',
      sellingPrice: '200.0',
      discountPercent: 15,
      sellPack: true,
      packSize: 12,
      packPrice: '1575.0',
      packSellingPrice: '1800.0',
      packHasDiscount: true,
      packDiscountPercent: 12.5,
    },
    '3',
  );
  expect(loaded.selling).toMatchObject({ discountMode: 'percent', discountPercent: '15', packDiscountMode: 'percent', packDiscountPercent: '12.5' });
});

test('the color disclaimer is loaded and sent, and only a product with colors shows it', () => {
  const red = [{ name: 'Red', hex: '#D32F2F' }];
  expect(formFromProduct({ name: 'Chart paper', colors: red, colorDisclaimer: true }, '1').colorDisclaimer).toBe(true);
  expect(formFromProduct({ name: 'Ball pen', colors: red }, '1').colorDisclaimer).toBe(false);
  expect(emptyProductForm().colorDisclaimer).toBe(false);
  expect(fields({ ...emptyProductForm('1'), colors: red, colorDisclaimer: true })['product[color_disclaimer]']).toBe('true');
  // Its colors removed, the product no longer shows it.
  expect(fields({ ...emptyProductForm('1'), colors: [], colorDisclaimer: true })['product[color_disclaimer]']).toBe('false');
});

test('sends sizes in their order, the product priced by the default size', () => {
  const small = { ...newSize(), id: 3, name: 'Small', stock: '4', cost: '30', price: '50' };
  const medium = {
    ...newSize(true),
    name: 'Medium',
    code: 'M',
    sku: 'MK-M',
    stock: '25',
    cost: '40',
    sellSingle: false,
    sellPack: true,
    packSize: '12',
    packPrice: '700',
  };
  const sent = fields({ ...emptyProductForm('2'), name: 'Marker', hasSizes: true, sizes: [small, medium] });
  expect(sent['product[selling_price]']).toBe('700');
  expect(sent['product[purchasing_price]']).toBe('40');
  expect(sent['product[stock]']).toBe('29');
  expect(sent).not.toHaveProperty('product[sell_pack]');
  expect(JSON.parse(sent['product[sizes]'])).toEqual([
    expect.objectContaining({ id: 3, size_name: 'Small', size_code: 'Small', sku: '', status: 'active', is_default: false, stock: '4', selling_price: '50' }),
    expect.objectContaining({
      id: null,
      size_name: 'Medium',
      size_code: 'M',
      sku: 'MK-M',
      is_default: true,
      sell_single: false,
      sell_pack: true,
      pack_size: '12',
      pack_price: '700',
    }),
  ]);
});

test('a size is its name and price; the code and SKU it has are sent back as stored', () => {
  // As the edit form loads Marker Set: Small has its own code and SKU, neither of which the form shows.
  const loaded = formFromProduct(
    { name: 'Marker Set', sizes: [{ id: 1, sizeName: 'Small', sizeCode: 'S', sku: 'MS-S', status: 'active', stock: 10, sellingPrice: '200.0' }] },
    '1',
  );
  const added = { ...newSize(), name: '150', price: '150', stock: '5' };
  const sent = JSON.parse(fields({ ...loaded, sizes: [...loaded.sizes, added] })['product[sizes]']);
  expect(sent[0]).toMatchObject({ id: 1, size_name: 'Small', size_code: 'S', sku: 'MS-S', selling_price: '200' });
  // A new size: its code is its name, and it has no SKU.
  expect(sent[1]).toMatchObject({ id: null, size_name: '150', size_code: '150', sku: '', selling_price: '150' });
  // Two sizes with one SKU are left to the server (the form can't change SKUs).
  const twin = { ...newSize(), name: 'Large', price: '300', stock: '1', sku: 'MS-S' };
  expect(productFormProblems({ ...loaded, sizes: [...loaded.sizes, twin] }).messages).toEqual([]);
});

test('sums up a size on one line, leaving out what is not filled in', () => {
  const small = { ...newSize(), stock: '15', price: '20', discount: '18', sellPack: true, packSize: '10', packPrice: '180', packDiscount: '' };
  expect(stockAndPricesSummary(small, true)).toBe('15 pieces · single ₨18 (was ₨20) · pack of 10 ₨180');
  // Stock left out when it isn't tracked; a pack without its price isn't listed yet.
  expect(stockAndPricesSummary({ ...small, sellSingle: false, packPrice: '' }, false)).toBe('Not set up yet');
  expect(stockAndPricesSummary({ ...small, stock: '1', sellPack: false }, true)).toBe('1 piece · single ₨18 (was ₨20)');
});

test('stock may be left empty only when it is not tracked', () => {
  const form = { ...emptyProductForm('1'), name: 'Eraser', cost: '4.66', selling: { ...EMPTY_SELLING, price: '20' } };
  expect(productFormProblems(form).messages).toEqual(['Enter the stock (0 or more pieces).']);
  expect(productFormProblems({ ...form, trackStock: false }).messages).toEqual([]);
  expect(productFormProblems({ ...form, trackStock: false, stock: '-1' }).messages).toEqual(['The stock must be a whole number of 0 or more pieces.']);
  expect(fields({ ...form, trackStock: false })['product[stock]']).toBe('');
  const sized = { ...form, trackStock: false, hasSizes: true, sizes: [{ ...newSize(true), name: 'Small', price: '20' }] };
  expect(productFormProblems(sized).messages).toEqual([]);
  expect(productFormProblems({ ...sized, trackStock: true }).messages).toEqual(['Size "Small": enter the stock (0 or more pieces).']);
});

test('the cost per piece takes 2 decimal places and reopens as typed', () => {
  const form = { ...emptyProductForm('1'), name: 'Eraser', stock: '5', selling: { ...EMPTY_SELLING, price: '20' } };
  for (const cost of ['4.66', '12.50', '99.99', '100']) expect(productFormProblems({ ...form, cost }).messages).toEqual([]);
  expect(productFormProblems({ ...form, cost: '4.666' }).messages).toEqual(['The cost per piece can have at most 2 decimal places (like 4.66).']);
  expect(fields({ ...form, cost: '4.66' })['product[purchasing_price]']).toBe('4.66');
  const reopened = (purchasingPrice: string) => formFromProduct({ name: 'Eraser', stock: 5, purchasingPrice, sellingPrice: '20.0' }, '1').cost;
  expect([reopened('4.66'), reopened('12.5'), reopened('99.99'), reopened('30.0')]).toEqual(['4.66', '12.50', '99.99', '30']);
});

test('rate changes frequently is off for a new product, loaded as the API sends it, and always sent', () => {
  expect(emptyProductForm().rateChangesFrequently).toBe(false);
  expect(fields(emptyProductForm())['product[rate_changes_frequently]']).toBe('false');
  // The API leaves it out unless it is on.
  expect(formFromProduct({ name: 'Pencil' }, '1').rateChangesFrequently).toBe(false);
  const marked = formFromProduct({ name: 'Gold Pen', rateChangesFrequently: true }, '1');
  expect(marked.rateChangesFrequently).toBe(true);
  expect(fields(marked)['product[rate_changes_frequently]']).toBe('true');
  expect(fields({ ...marked, rateChangesFrequently: false })['product[rate_changes_frequently]']).toBe('false');
});

test('bulk: sent as the pack mode, checked in its own words, loaded back, summed up per piece', () => {
  const selling = { ...EMPTY_SELLING, price: '120', sellPack: true, packMode: 'bulk' as const, packSize: '12', packPrice: '100' };
  const form: ProductFormState = { ...emptyProductForm('3'), name: 'Notebook', stock: '40', selling };
  expect(fields(form)['product[pack_mode]']).toBe('bulk');
  expect(productFormProblems(form).messages).toEqual([]);
  expect(productFormProblems({ ...form, selling: { ...selling, packSize: '1' } }).messages).toEqual([
    'The bulk minimum quantity must be a whole number of at least 2.',
  ]);
  expect(productFormProblems({ ...form, selling: { ...selling, packPrice: '' } }).messages).toEqual(['Enter the bulk price per piece.']);
  expect(stockAndPricesSummary({ ...selling, stock: '40' }, true)).toBe('40 pieces · single ₨120 · bulk 12+ ₨100 each');
  expect(
    formFromProduct({ name: 'Notebook', sellPack: true, packMode: 'bulk', packSize: 12, packPrice: '100.0', packSellingPrice: '100.0' }, '3').selling.packMode,
  ).toBe('bulk');
});

test('weights: typed in g or kg, sent as whole grams for the product and each size, loaded back, a wrong one named', () => {
  const selling = { ...EMPTY_SELLING, price: '50', weight: { value: '0.12', unit: 'kg' as const }, packWeight: { value: '650', unit: 'g' as const } };
  const form: ProductFormState = { ...emptyProductForm('1'), name: 'Crayons', stock: '5', selling };
  expect(fields(form)['product[weight_grams]']).toBe('120');
  expect(fields(form)['product[pack_weight_grams]']).toBe('650');

  const size = { ...newSize(true), name: 'A4', price: '90', stock: '1', weight: { value: '1.5', unit: 'kg' as const } };
  const sized: ProductFormState = { ...form, hasSizes: true, sizes: [size] };
  const [payload] = JSON.parse(fields(sized)['product[sizes]']);
  expect(payload).toMatchObject({ weight_grams: '1500', pack_weight_grams: '' });
  expect(fields(sized)).not.toHaveProperty('product[weight_grams]');

  const loaded = formFromProduct({ name: 'Crayons', sellingPrice: '50.0', weightGrams: 2000, packWeightGrams: 650 }, '1');
  expect(loaded.selling.weight).toEqual({ value: '2', unit: 'kg' });
  expect(loaded.selling.packWeight).toEqual({ value: '650', unit: 'g' });

  expect(sellingProblems({ ...selling, weight: { value: '12.5', unit: 'g' } })).toContain(
    'enter the weight per piece from 1 g to 100 kg (whole grams, or kg with up to 3 decimals)',
  );
  expect(sellingProblems({ ...selling, sellPack: true, packWeight: { value: '200', unit: 'kg' } })).toContain(
    'enter the pack weight from 1 g to 100 kg (whole grams, or kg with up to 3 decimals)',
  );
});
