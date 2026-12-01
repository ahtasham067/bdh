// Before the run: the test stack's courier gets this suite's stub city list (e2e/support.ts TEST_CITIES),
// so a spec that doesn't reset still finds cities at checkout. The seed and the app hold none.
const CONTROL_URL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';

export default async function globalSetup(): Promise<void> {
  const { TEST_CITIES } = await import('./support');
  const response = await fetch(`${CONTROL_URL}/courier-cities`, { method: 'POST', body: JSON.stringify({ cities: TEST_CITIES }) });
  if (!response.ok) throw new Error(`The test stack's control server didn't take the test cities: ${await response.text()}`);
}
