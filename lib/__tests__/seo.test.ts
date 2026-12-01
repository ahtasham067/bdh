import { generateMetadata, metaDescription, pageSEO, productPath } from '../seo';
import { faqEntries, faqText } from '../faq';
import { breadcrumbSchema, faqSchema, jsonLd, productSchema, storeSchema, websiteSchema } from '../seo-schema';
import { STORE_CONTACT, STORE_PIN } from '../store-contact';

const saved = { ...process.env };
beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://www.example.com';
  delete process.env.VERCEL_ENV;
});
afterEach(() => {
  process.env = { ...saved };
});

describe('metadata', () => {
  test('a product page: its own title, description, canonical and share image', () => {
    const description = 'Eight fibre-tip markers in bright colours, washable, with vented caps for school art work.';
    const metadata = generateMetadata(
      pageSEO.product({ id: 5, name: 'Marker Set', slug: 'marker-set', category: 'Stationery', description, image: 'https://res.cloudinary.com/x/marker.jpg' }),
    );
    expect(metadata.title).toEqual({ absolute: 'Marker Set – Price in Sahiwal | BDH' });
    expect(metadata.description).toBe(description);
    expect(metadata.alternates).toEqual({ canonical: 'https://www.example.com/products/marker-set' });
    expect(metadata.openGraph).toMatchObject({
      url: 'https://www.example.com/products/marker-set',
      locale: 'en_PK',
      images: [{ url: 'https://res.cloudinary.com/x/marker.jpg', alt: 'Marker Set' }],
    });
    expect(metadata.robots).toMatchObject({ index: true, follow: true });
  });

  test('without a photo, the default share image; without a description, one is written', () => {
    const metadata = generateMetadata(pageSEO.product({ id: 7, name: 'Eraser', image: '/products/eraser.jpg' }));
    expect(metadata.openGraph?.images).toEqual([{ url: 'https://www.example.com/og-default-image.jpg', width: 1200, height: 630, alt: 'Eraser' }]);
    expect(metadata.description).toBe('Buy Eraser at Bharawan Di Hatti, Sahiwal. Home delivery, cash on delivery.');
    expect(productPath({ id: 7 })).toBe('/products/7');
  });

  test('a product without a real description: its price and stock, then any short note of its own', () => {
    const pen = { id: 1, name: 'Blue Ball Pen', price: '45.0', inStock: true, description: 'Multi Color' };
    expect(pageSEO.product(pen).description).toBe('Buy Blue Ball Pen for ₨45 at Bharawan Di Hatti, Sahiwal. Home delivery, cash on delivery. Multi Color');
    const sizes = [
      { id: 1, sizeName: 'Small', price: '200.0', stock: 3 },
      { id: 2, sizeName: 'Large', price: '250.0', stock: 3 },
    ];
    expect(pageSEO.product({ id: 2, name: 'Marker Set', price: '200.0', hasSizes: true, sizes, inStock: false }).description).toBe(
      'Buy Marker Set from ₨200 at Bharawan Di Hatti, Sahiwal. Out of stock at the moment.',
    );
  });

  test('local titles: the home page, the FAQ, categories and the contact page name Sahiwal', () => {
    expect(generateMetadata(pageSEO.home()).title).toEqual({ absolute: 'Kids, Toys & Stationery Shop in Sahiwal | Bharawan Di Hatti' });
    expect(generateMetadata(pageSEO.faq())).toMatchObject({
      title: { absolute: 'FAQ: Buying Stationery in Sahiwal | BDH' },
      alternates: { canonical: 'https://www.example.com/faq' },
    });
    expect(generateMetadata(pageSEO.category({ name: 'Stationery' }, '/categories/stationery')).title).toEqual({
      absolute: 'Stationery in Sahiwal: Prices & Delivery | BDH',
    });
    expect(generateMetadata(pageSEO.contact()).title).toEqual({ absolute: 'Contact, Address & Shop Timings in Sahiwal | BDH' });
    for (const seo of [pageSEO.home(), pageSEO.products(), pageSEO.faq(), pageSEO.contact(), pageSEO.howToOrder()]) {
      expect((seo.description ?? '').length).toBeLessThanOrEqual(155);
    }
  });

  test('the product list has a descriptive title', () => {
    expect(generateMetadata(pageSEO.products()).title).toEqual({ absolute: 'Buy Stationery Online in Sahiwal | BDH' });
  });

  test('private pages and search results are noindex, and so is every page of a preview deployment', () => {
    expect(generateMetadata(pageSEO.cart()).robots).toMatchObject({ index: false, follow: true });
    expect(generateMetadata(pageSEO.search('pen')).robots).toMatchObject({ index: false });
    process.env.VERCEL_ENV = 'preview';
    expect(generateMetadata(pageSEO.home()).robots).toMatchObject({ index: false });
  });

  test('long descriptions end on a whole word', () => {
    const text = 'word '.repeat(60);
    const short = metaDescription(text);
    expect(short.length).toBeLessThanOrEqual(155);
    expect(short.endsWith('word…')).toBe(true);
  });
});

describe('structured data', () => {
  const pen = {
    id: 1,
    name: 'Blue Ball Pen',
    slug: 'blue-ball-pen',
    price: '45.0',
    sellingPrice: '50.0',
    hasDiscount: true,
    stock: 100,
    inStock: true,
    category: 'Stationery',
    image: 'https://res.cloudinary.com/x/pen.jpg',
  };

  test('a product with one price: an Offer in PKR, in stock, with its photo', () => {
    expect(productSchema(pen)).toMatchObject({
      '@type': 'Product',
      name: 'Blue Ball Pen',
      url: 'https://www.example.com/products/blue-ball-pen',
      image: 'https://res.cloudinary.com/x/pen.jpg',
      category: 'Stationery',
      offers: {
        '@type': 'Offer',
        price: '45.00',
        priceCurrency: 'PKR',
        availability: 'https://schema.org/InStock',
        seller: { '@type': 'Store', '@id': 'https://www.example.com/#store', name: 'Bharawan Di Hatti' },
      },
    });
  });

  test('sizes and packs make an AggregateOffer; no photo, no image; out of stock says so', () => {
    const markers = {
      id: 5,
      name: 'Marker Set',
      slug: 'marker-set',
      price: '200.0',
      hasSizes: true,
      inStock: false,
      image: '/products/marker-set.jpg',
      sizes: [
        { id: 1, sizeName: 'Small', price: '200.0', stock: 0, sellPack: true, packSize: 10, packPrice: '1800.0' },
        { id: 2, sizeName: 'Medium', price: '250.0', stock: 0 },
      ],
    };
    const schema = productSchema(markers)!;
    expect(schema).not.toHaveProperty('image');
    expect(schema.offers).toMatchObject({
      '@type': 'AggregateOffer',
      lowPrice: '200.00',
      highPrice: '1800.00',
      offerCount: 3,
      availability: 'https://schema.org/OutOfStock',
    });
  });

  test('a product with several pictures lists them all, the cover first', () => {
    const images = [
      { id: 2, url: 'https://res.cloudinary.com/x/pen-side.jpg', isCover: false },
      { id: 1, url: 'https://res.cloudinary.com/x/pen.jpg', isCover: true },
    ];
    expect(productSchema({ ...pen, images })?.image).toEqual(['https://res.cloudinary.com/x/pen.jpg', 'https://res.cloudinary.com/x/pen-side.jpg']);
  });

  test('no price, no product schema', () => {
    expect(productSchema({ ...pen, price: '0', sellingPrice: '0' })).toBeNull();
  });

  test('the store, the website with its search, and breadcrumbs', () => {
    expect(storeSchema()).toMatchObject({
      '@type': 'Store',
      telephone: STORE_CONTACT.phoneHref.replace(/^tel:/, ''),
      address: { streetAddress: 'Urdu Bazar', addressLocality: 'Sahiwal', addressCountry: 'PK' },
      geo: { latitude: STORE_PIN.lat, longitude: STORE_PIN.lng },
      department: [
        // Each outlet's own pin on Google Maps.
        {
          '@type': 'Store',
          name: 'Bharawan Di Hatti, Outlet 1, Urdu Bazar',
          address: { streetAddress: 'Urdu Bazar' },
          hasMap: 'https://www.google.com/maps?q=30.663578033447266,73.1095962524414&z=17&hl=en',
        },
        {
          '@type': 'Store',
          name: 'Bharawan Di Hatti, Outlet 2, Pakpattan Bazar',
          address: { streetAddress: 'Pakpattan Bazar' },
          hasMap: 'https://www.google.com/maps?q=30.663490295410156,73.10984802246094&z=17&hl=en',
        },
        {
          '@type': 'Store',
          name: 'Bharawan Di Hatti, Outlet 3, Sadar Bazar',
          address: { streetAddress: 'Sadar Bazar' },
          hasMap: 'https://www.google.com/maps?q=30.66405487060547,73.10975646972656&z=17&hl=en',
        },
      ],
      openingHoursSpecification: [
        { dayOfWeek: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'], opens: '08:00', closes: '21:00' },
        { dayOfWeek: 'Friday', opens: '08:00', closes: '11:00' },
        { dayOfWeek: 'Friday', opens: '15:00', closes: '21:00' },
      ],
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'PK',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: 14,
        returnMethod: 'https://schema.org/ReturnInStore',
        refundType: 'https://schema.org/FullRefund',
        merchantReturnLink: 'https://www.example.com/return-policy',
      },
    });
    expect(storeSchema().hasMerchantReturnPolicy).not.toHaveProperty('returnFees');
    // A LocalBusiness that AI assistants can tie to its Maps listing, under every name it goes by.
    expect(storeSchema()).toMatchObject({
      alternateName: ['BDH'],
      address: { postalCode: '57000', addressRegion: 'Punjab' },
      areaServed: [
        { '@type': 'City', name: 'Sahiwal' },
        { '@type': 'Country', name: 'Pakistan' },
      ],
      sameAs: [STORE_CONTACT.mapsUrl],
      contactPoint: { '@type': 'ContactPoint', telephone: STORE_CONTACT.phoneHref.replace(/^tel:/, ''), availableLanguage: ['English', 'Urdu'] },
    });
    expect(websiteSchema()).toMatchObject({ potentialAction: { target: { urlTemplate: 'https://www.example.com/products?search={search_term_string}' } } });
    expect(
      breadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Stationery', path: '/categories/stationery' },
      ]),
    ).toMatchObject({
      itemListElement: [
        { position: 1, name: 'Home', item: 'https://www.example.com/' },
        { position: 2, name: 'Stationery', item: 'https://www.example.com/categories/stationery' },
      ],
    });
  });

  test('the FAQ: one Question per entry, its answer the text the page shows, about the store', () => {
    const entries = faqEntries();
    const schema = faqSchema(entries) as { '@type': string; about: unknown; mainEntity: { name: string; acceptedAnswer: { text: string } }[] };
    expect(schema['@type']).toBe('FAQPage');
    expect(schema.about).toEqual({ '@type': 'Store', '@id': 'https://www.example.com/#store', name: 'Bharawan Di Hatti' });
    expect(schema.mainEntity).toHaveLength(15);
    expect(schema.mainEntity[0]).toEqual({
      '@type': 'Question',
      name: entries[0].question,
      acceptedAnswer: { '@type': 'Answer', text: faqText(entries[0]) },
    });
  });

  test('no product name can close the script tag', () => {
    expect(jsonLd({ name: '</script><script>alert(1)</script>' })).not.toContain('</script>');
  });
});
