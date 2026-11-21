import { isAppVersion } from '@/lib/app-version';
import { FAQ_PATH } from '@/lib/faq';
import { ORDER_TUTORIAL_PATH } from '@/lib/order-tutorial';
import { PRIVACY_POLICY_PATH } from '@/lib/privacy-policy';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { absoluteUrl } from '@/lib/site';
import { STORE_CONTACT } from '@/lib/store-contact';

// GET /api/app/config (the mobile app's contract, milestone M0a): which app versions to prompt or
// force to update, and what this server offers the app. Everything comes from the environment or the
// shop's fixed details; nothing is read from the database.
//
// - APP_IOS_LATEST_VERSION, APP_ANDROID_LATEST_VERSION: below it the app suggests an update.
// - APP_IOS_MINIMUM_VERSION, APP_ANDROID_MINIMUM_VERSION: below it the app blocks checkout.
//   Unset (or not a version like 1.2.0): no prompt, and the field is left out.
// - APP_UPDATE_MESSAGE: optional text for the forced update.
// - APP_IOS_STORE_URL, APP_ANDROID_STORE_URL: the store page (https), left out until set.
// `flags.push` stays false until push sending exists (milestone M0d); `pages` gains the account
// deletion page with milestone M0c.

export type AppPlatform = 'ios' | 'android';

export interface AppConfigFlags {
  onlinePayments: boolean;
  courierTracking: boolean;
}

export interface AppConfig {
  minimumVersion?: string;
  latestVersion?: string;
  message: string | null;
  storeUrl?: string;
  flags: { push: boolean; onlinePayments: boolean; courierTracking: boolean };
  contact: { phone: string; whatsapp: string };
  pages: { faq: string; howToOrder: string; returnPolicy: string; privacyPolicy: string };
}

type Env = Record<string, string | undefined>;

const warned = new Set<string>();
/** Says once per server which variable is set but unusable (its name, never its value). */
function ignored(name: string, why: string): undefined {
  if (!warned.has(name)) {
    warned.add(name);
    console.warn(`[app-config] ${name} ${why}: ignored.`);
  }
  return undefined;
}

function versionFrom(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  if (!value) return undefined;
  return isAppVersion(value) ? value : ignored(name, 'is not a version like 1.2.0');
}

function storeUrlFrom(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  if (!value) return undefined;
  try {
    if (new URL(value).protocol === 'https:') return value;
  } catch {
    // not a URL
  }
  return ignored(name, 'is not an https address');
}

export function appConfig(platform: AppPlatform, flags: AppConfigFlags, env: Env = process.env): AppConfig {
  const prefix = platform === 'ios' ? 'APP_IOS' : 'APP_ANDROID';
  const minimumVersion = versionFrom(env, `${prefix}_MINIMUM_VERSION`);
  const latestVersion = versionFrom(env, `${prefix}_LATEST_VERSION`);
  const storeUrl = storeUrlFrom(env, `${prefix}_STORE_URL`);
  return {
    ...(minimumVersion && { minimumVersion }),
    ...(latestVersion && { latestVersion }),
    message: env.APP_UPDATE_MESSAGE?.trim() || null,
    ...(storeUrl && { storeUrl }),
    flags: { push: false, onlinePayments: flags.onlinePayments, courierTracking: flags.courierTracking },
    contact: { phone: STORE_CONTACT.phoneDisplay, whatsapp: STORE_CONTACT.whatsappUrl },
    pages: {
      faq: absoluteUrl(FAQ_PATH),
      howToOrder: absoluteUrl(ORDER_TUTORIAL_PATH),
      returnPolicy: absoluteUrl(RETURN_POLICY_PATH),
      privacyPolicy: absoluteUrl(PRIVACY_POLICY_PATH),
    },
  };
}
