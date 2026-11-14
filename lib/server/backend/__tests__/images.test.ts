import { attachmentChange, identifyContentType, validateImage } from '../images';
import { Errors } from '../model';

const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const bytes = (values: number[] | string) => (typeof values === 'string' ? new TextEncoder().encode(values) : new Uint8Array(values));
const file = (content: number[] | string, name: string, type = '') => new File([bytes(content)], name, { type });

describe('identifyContentType (Marcel, as Active Storage uses it)', () => {
  test('magic bytes win over the declared type and the name', async () => {
    expect(await identifyContentType(file(PNG, 'photo.jpg', 'image/jpeg'))).toBe('image/png');
    expect(await identifyContentType(file(JPEG, 'photo', ''))).toBe('image/jpeg');
    expect(await identifyContentType(file('GIF89a....', 'a.gif'))).toBe('image/gif');
    expect(await identifyContentType(file('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'a.webp'))).toBe('image/webp');
    expect(await identifyContentType(file('%PDF-1.7', 'fake.jpg', 'image/jpeg'))).toBe('application/pdf');
  });

  test('without magic: the declared type, then the extension', async () => {
    expect(await identifyContentType(file('hello', 'notes.txt', 'text/plain'))).toBe('text/plain');
    expect(await identifyContentType(file('corrupt', 'photo.jpg', 'image/jpeg'))).toBe('image/jpeg');
    expect(await identifyContentType(file('corrupt', 'photo.png', 'application/octet-stream'))).toBe('image/png');
    expect(await identifyContentType(file('corrupt', 'photo', ''))).toBe('application/octet-stream');
  });
});

describe('attachmentChange (record.image = value)', () => {
  test('absent means no change; nil, "" and an unselected file field detach', async () => {
    expect(await attachmentChange({}, 'image')).toEqual({ kind: 'none' });
    expect(await attachmentChange({ image: null }, 'image')).toEqual({ kind: 'remove' });
    expect(await attachmentChange({ image: '' }, 'image')).toEqual({ kind: 'remove' });
    expect(await attachmentChange({ image: new File([], '') }, 'image')).toEqual({ kind: 'remove' });
  });

  test('a file attaches with its identified type', async () => {
    const change = await attachmentChange({ image: file(JPEG, 'a.jpg', 'image/jpeg') }, 'image');
    expect(change).toMatchObject({ kind: 'attach', contentType: 'image/jpeg' });
  });

  test('any other string fails like an invalid signed blob id', async () => {
    await expect(attachmentChange({ image: 'abc' }, 'image')).rejects.toMatchObject({ status: 500 });
  });
});

describe('validateImage', () => {
  const allowed = ['image/jpeg', 'image/png'];

  test('type first, then size (messages as in the models)', async () => {
    const errors = new Errors();
    validateImage(errors, 'image_file', await attachmentChange({ image: file('hello', 'a.txt', 'text/plain') }, 'image'), allowed);
    // Over 4 MB (under Vercel's 4.5 MB request limit, so the app still answers).
    const big = new File([new Uint8Array([...JPEG, ...new Uint8Array(4 * 1024 * 1024)])], 'big.jpg', { type: 'image/jpeg' });
    validateImage(errors, 'image', await attachmentChange({ image: big }, 'image'), allowed);
    validateImage(errors, 'image', await attachmentChange({ image: file(JPEG, 'ok.jpg') }, 'image'), allowed);
    expect(errors.fullMessages()).toEqual(['Image file JPEG and PNG files can be uploaded', 'Image should be less than 4MB']);
  });
});
