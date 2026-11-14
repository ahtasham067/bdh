import { fetchSheetPictures, PICTURES_MAX_BYTES, thumbnailUrl } from '../sheet-pictures';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const link = (name: string) => `https://res.cloudinary.com/shop/image/upload/v1/bdh/production/${name}`;

test('only Cloudinary pictures have a thumbnail: square, JPEG, small', () => {
  expect(thumbnailUrl(link('a.png'), '')).toBe('https://res.cloudinary.com/shop/image/upload/c_pad,b_white,w_240,h_240,f_jpg,q_75/v1/bdh/production/a.png');
  expect(thumbnailUrl(link('a.png'), 'http://127.0.0.1:4010')).toBe('http://127.0.0.1:4010/shop/image/upload/c_pad,b_white,w_240,h_240,f_jpg,q_75/v1/bdh/production/a.png');
  expect(thumbnailUrl('https://example.com/a.jpg', '')).toBeNull();
  expect(thumbnailUrl('http://res.cloudinary.com/shop/image/upload/v1/a.jpg', '')).toBeNull();
  expect(thumbnailUrl('/products/blue-pen.jpg', '')).toBeNull();
});

test('fetches each link once; failures, other hosts and non-pictures are missing', async () => {
  const asked: string[] = [];
  const fake = (async (url: string) => {
    asked.push(url);
    if (url.includes('gone')) return new Response('not found', { status: 404 });
    if (url.includes('page')) return new Response('<html></html>', { status: 200 });
    if (url.includes('slow')) throw new Error('timeout');
    return new Response(url.includes('.png') ? PNG : JPEG, { status: 200 });
  }) as unknown as typeof fetch;
  const links = [link('a.jpg'), link('a.jpg'), link('b.png'), link('gone.jpg'), link('page.jpg'), link('slow.jpg'), 'https://example.com/c.jpg'];
  const { pictures, missing } = await fetchSheetPictures(links, fake);
  expect([...pictures.keys()].sort()).toEqual([link('a.jpg'), link('b.png')]);
  expect(pictures.get(link('a.jpg'))?.extension).toBe('jpeg');
  expect(pictures.get(link('b.png'))?.extension).toBe('png');
  expect([...missing].sort()).toEqual(['https://example.com/c.jpg', link('gone.jpg'), link('page.jpg'), link('slow.jpg')].sort());
  // Never another host, and each link once.
  expect(asked.every((url) => url.startsWith('https://res.cloudinary.com/'))).toBe(true);
  expect(asked.filter((url) => url.includes('/a.jpg'))).toHaveLength(1);
});

test('pictures stop being added past the size guard, and the rest are missing', async () => {
  const big = Buffer.concat([JPEG, Buffer.alloc(250 * 1024)]);
  const fake = (async () => new Response(big, { status: 200 })) as unknown as typeof fetch;
  const links = Array.from({ length: 12 }, (_, i) => link(`p${i}.jpg`));
  const { pictures, missing } = await fetchSheetPictures(links, fake);
  expect(pictures.size).toBe(Math.floor(PICTURES_MAX_BYTES / big.length));
  expect(pictures.size + missing.size).toBe(12);
});
