import 'server-only';
import { isAppVersion } from '@/lib/app-version';
import { appConfig } from '@/lib/server/app-config';
import { courierEnabled } from '@/lib/server/courier';
import { paymentProvider } from '@/lib/server/payments';
import { pushEnabled } from '@/lib/server/push';
import { renderJson, stringParam } from '../http';
import type { ActionContext } from '../router';

// GET /app/config?platform=ios|android&version=1.2.0 (added after the port, for the mobile app): update
// prompts and what the server offers (lib/server/app-config.ts). Anyone may ask; it holds no secret.
export async function show(ctx: ActionContext): Promise<Response> {
  const platform = stringParam(ctx.params.platform)?.trim().toLowerCase();
  const version = stringParam(ctx.params.version)?.trim() ?? '';
  if (platform !== 'ios' && platform !== 'android') return renderJson({ message: 'platform must be ios or android.' }, 422);
  if (!isAppVersion(version)) return renderJson({ message: 'version must be an app version like 1.2.0.' }, 422);
  return renderJson(appConfig(platform, { push: pushEnabled(), onlinePayments: paymentProvider() !== null, courierTracking: courierEnabled() }));
}
