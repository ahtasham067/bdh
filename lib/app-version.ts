/** An app version as the stores and the mobile app's `X-App-Version` header carry it: `1.2.0`. */
export function isAppVersion(value: string): boolean {
  return /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(value);
}
