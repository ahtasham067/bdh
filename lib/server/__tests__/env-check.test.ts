import { missingEnv } from '../env-check';

const complete = {
  NEXT_PUBLIC_SITE_URL: 'https://www.example.com',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
  SUPABASE_SECRET_KEY: 'sb_secret_x',
  CLOUDINARY_CLOUD_NAME: 'cloud',
  CLOUDINARY_API_KEY: 'key',
  CLOUDINARY_API_SECRET: 'secret',
  RESEND_API_KEY: 're_x',
  EMAIL_FROM: 'Bharawan Di Hatti <no-reply@example.com>',
  CONTACT_EMAIL_TO: 'shop@example.com',
};

test('nothing is missing from a complete environment', () => {
  expect(missingEnv(complete)).toEqual([]);
});

test('missing or blank variables are named', () => {
  expect(missingEnv({ ...complete, SUPABASE_SECRET_KEY: undefined, EMAIL_FROM: '  ' })).toEqual(['SUPABASE_SECRET_KEY', 'EMAIL_FROM']);
});

test('one CLOUDINARY_URL stands for the three Cloudinary variables', () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, ...rest } = complete;
  expect(missingEnv(rest)).toEqual(['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']);
  expect(missingEnv({ ...rest, CLOUDINARY_URL: 'cloudinary://key:secret@cloud' })).toEqual([]);
});
