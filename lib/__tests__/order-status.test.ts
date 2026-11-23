import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DELIVERED_FINAL_MESSAGE, isDeliveredStatus } from '../order-status';

test('delivered, whatever its case or spacing; every other status moves on', () => {
  for (const status of ['delivered', 'Delivered', ' DELIVERED ']) expect(isDeliveredStatus(status)).toBe(true);
  for (const status of ['pending', 'approved', 'on-the-way', 'on_the_way', 'cancelled', 'delivered-ish', '', null, undefined]) {
    expect(isDeliveredStatus(status)).toBe(false);
  }
});

test("the API's message is the one the database raises", () => {
  expect(DELIVERED_FINAL_MESSAGE).toBe("This order is delivered, so it can't be changed.");
  const migration = readFileSync(path.join(__dirname, '../../supabase/migrations/20261123000001_delivered_final.sql'), 'utf8');
  expect(migration).toContain(`raise exception '${DELIVERED_FINAL_MESSAGE.replace("'", "''")}'`);
  // The trigger reads the status as isDeliveredStatus does.
  expect(migration).toContain("when (lower(btrim(old.status)) = 'delivered')");
});
