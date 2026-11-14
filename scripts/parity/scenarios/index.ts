import type { Suite } from '../lib/types.ts';
import { authAdmin, authCustomer } from './auth.ts';
import { catalogRead } from './catalog-read.ts';
import { categoriesWrite } from './categories-write.ts';
import { importSuite } from './import.ts';
import { orders } from './orders.ts';
import { productsWrite } from './products-write.ts';
import { sizesWrite } from './sizes-write.ts';

/** Every suite starts from the seeded snapshot; scenarios inside a suite run in order and share state. */
export const SUITES: Suite[] = [catalogRead, authCustomer, authAdmin, orders, productsWrite, sizesWrite, categoriesWrite, importSuite];

export function findScenario(suiteId: string, scenarioId: string) {
  return SUITES.find((suite) => suite.id === suiteId)?.scenarios.find((item) => item.id === scenarioId);
}
