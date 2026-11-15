import { errorMessage } from '@/lib/client/errors';
import { uploadImage } from '@/lib/server/cloudinary';
import { attachmentChange, identifyContentType, IMAGE_STORAGE_NOT_SET_UP, IMAGE_UPLOAD_FAILED, ImageUploadFailed, storeImage, validateImage } from '../images';
import { Errors } from '../model';

jest.mock('@/lib/server/cloudinary', () => ({ ...jest.requireActual('@/lib/server/cloudinary'), uploadImage: jest.fn() }));
const upload = uploadImage as jest.MockedFunction<typeof uploadImage>;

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

describe('storeImage (the upload before a save)', () => {
  const saved = { ...process.env };
  const KEYS = ['CLOUDINARY_URL', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const attach = async () => attachmentChange({ image: file(JPEG, 'a.jpg', 'image/jpeg') }, 'image');
  beforeEach(() => {
    for (const key of KEYS) delete process.env[key];
    upload.mockReset();
  });
  afterAll(() => {
    process.env = saved;
  });

  test('nothing to upload without a new file', async () => {
    expect(await storeImage({ kind: 'none' })).toBeNull();
    expect(await storeImage({ kind: 'remove' })).toBeNull();
  });

  test('without the Cloudinary keys: a message saying so, and no upload tried', async () => {
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: 'shop', CLOUDINARY_API_KEY: '' });
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failure = storeImage(await attach());
    await expect(failure).rejects.toBeInstanceOf(ImageUploadFailed);
    await expect(storeImage(await attach())).rejects.toThrow(IMAGE_STORAGE_NOT_SET_UP);
    expect(upload).not.toHaveBeenCalled();
    expect(log.mock.calls[0][0]).toContain('CLOUDINARY_');
    log.mockRestore();
  });

  test('the product and category forms show both messages as they are', () => {
    for (const message of [IMAGE_STORAGE_NOT_SET_UP, IMAGE_UPLOAD_FAILED]) {
      expect(errorMessage(422, { message, errors: [message] }, { action: 'create this product' })).toBe(message);
    }
  });

  test('an upload Cloudinary refuses: a message to try again (the cause is logged)', async () => {
    Object.assign(process.env, { CLOUDINARY_CLOUD_NAME: 'shop', CLOUDINARY_API_KEY: 'key', CLOUDINARY_API_SECRET: 'secret' });
    upload.mockRejectedValue(new Error('Must supply api_key'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(storeImage(await attach())).rejects.toThrow(IMAGE_UPLOAD_FAILED);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  test('set up (the three keys, or CLOUDINARY_URL): the stored picture', async () => {
    process.env.CLOUDINARY_URL = 'cloudinary://key:secret@shop';
    upload.mockResolvedValue({ url: 'https://res.cloudinary.com/shop/a.jpg', publicId: 'bdh/a' });
    expect(await storeImage(await attach())).toEqual({ url: 'https://res.cloudinary.com/shop/a.jpg', publicId: 'bdh/a' });
    expect(upload).toHaveBeenCalledWith(expect.any(File), 'image/jpeg');
  });
});
