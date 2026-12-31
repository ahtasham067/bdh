/** What `serve.ts` was asked to do (its command line). */
export interface ServeOptions {
  /** Build Next first (--no-build reuses the last build). */
  build: boolean;
  /**
   * Leave the local database as it is (--keep-data): its settings, products, orders and accounts. For
   * using the shop, as bdh-app's `npm run phone` does; the tests need the seed data, so they don't pass it.
   */
  keepData: boolean;
}

/** An argument it doesn't know stops it before anything is touched: a misspelt --keep-data must not reset. */
export function parseServeOptions(args: readonly string[]): ServeOptions {
  const unknown = args.filter((arg) => arg !== '--no-build' && arg !== '--keep-data');
  if (unknown.length > 0) throw new Error(`Unknown argument ${unknown[0]}`);
  return { build: !args.includes('--no-build'), keepData: args.includes('--keep-data') };
}
