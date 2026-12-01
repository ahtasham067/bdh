// After the run: the stub cities the tests gave the test stack's courier go again (the local database is
// shared with your own work on this computer).
const CONTROL_URL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';

export default async function globalTeardown(): Promise<void> {
  await fetch(`${CONTROL_URL}/courier-cities/clear`, { method: 'POST' }).catch(() => undefined);
}
