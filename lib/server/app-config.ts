import { ACCOUNT_DELETE_PATH } from '@/lib/account-closing';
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
// `flags.push` is true while push sending is set up (EXPO_ACCESS_TOKEN; milestone M0d, lib/server/push.ts).
// `pages.accountDeletion` is the account deletion page (milestone M0c), which the stores link to as well.

export type AppPlatform = 'ios' | 'android';

export interface AppConfigFlags {
  push: boolean;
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
  pages: { faq: string; howToOrder: string; returnPolicy: string; privacyPolicy: string; accountDeletion: string };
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

function versionFrom(name: string, raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return isAppVersion(value) ? value : ignored(name, 'is not a version like 1.2.0');
}

function storeUrlFrom(name: string, raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  try {
    if (new URL(value).protocol === 'https:') return value;
  } catch {
    // not a URL
  }
  return ignored(name, 'is not an https address');
}

/** Each platform's variables, named in full so scripts/ci/check-env.ts sees every one. */
function platformEnv(platform: AppPlatform, env: Env) {
  return platform === 'ios'
    ? {
        minimum: versionFrom('APP_IOS_MINIMUM_VERSION', env.APP_IOS_MINIMUM_VERSION),
        latest: versionFrom('APP_IOS_LATEST_VERSION', env.APP_IOS_LATEST_VERSION),
        storeUrl: storeUrlFrom('APP_IOS_STORE_URL', env.APP_IOS_STORE_URL),
      }
    : {
        minimum: versionFrom('APP_ANDROID_MINIMUM_VERSION', env.APP_ANDROID_MINIMUM_VERSION),
        latest: versionFrom('APP_ANDROID_LATEST_VERSION', env.APP_ANDROID_LATEST_VERSION),
        storeUrl: storeUrlFrom('APP_ANDROID_STORE_URL', env.APP_ANDROID_STORE_URL),
      };
}

export function appConfig(platform: AppPlatform, flags: AppConfigFlags, env: Env = process.env): AppConfig {
  const { minimum, latest, storeUrl } = platformEnv(platform, env);
  return {
    ...(minimum && { minimumVersion: minimum }),
    ...(latest && { latestVersion: latest }),
    message: env.APP_UPDATE_MESSAGE?.trim() || null,
    ...(storeUrl && { storeUrl }),
    flags: { push: flags.push, onlinePayments: flags.onlinePayments, courierTracking: flags.courierTracking },
    contact: { phone: STORE_CONTACT.phoneDisplay, whatsapp: STORE_CONTACT.whatsappUrl },
    pages: {
      faq: absoluteUrl(FAQ_PATH),
      howToOrder: absoluteUrl(ORDER_TUTORIAL_PATH),
      returnPolicy: absoluteUrl(RETURN_POLICY_PATH),
      privacyPolicy: absoluteUrl(PRIVACY_POLICY_PATH),
      accountDeletion: absoluteUrl(ACCOUNT_DELETE_PATH),
    },
  };
}
