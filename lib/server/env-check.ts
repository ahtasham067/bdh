// The environment a production server needs (docs/PRODUCTION_DEPLOYMENT_GUIDE.md, "Environment
// variables"). instrumentation.ts logs what is missing when a production server starts: names only.

type Env = Record<string, string | undefined>;

/** Each entry is satisfied by any one of its names. */
export const REQUIRED_ENV: readonly (readonly string[])[] = [
  ['NEXT_PUBLIC_SITE_URL'],
  ['SUPABASE_URL'],
  ['SUPABASE_PUBLISHABLE_KEY'],
  ['SUPABASE_SECRET_KEY'],
  // Cloudinary: the three variables, or one CLOUDINARY_URL.
  ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_URL'],
  ['CLOUDINARY_API_KEY', 'CLOUDINARY_URL'],
  ['CLOUDINARY_API_SECRET', 'CLOUDINARY_URL'],
  ['RESEND_API_KEY'],
  ['EMAIL_FROM'],
  ['CONTACT_EMAIL_TO'],
];

/** The required variables that are missing or empty (the first name of each). */
export function missingEnv(env: Env = process.env): string[] {
  return REQUIRED_ENV.filter((names) => !names.some((name) => env[name]?.trim())).map((names) => names[0]);
}
