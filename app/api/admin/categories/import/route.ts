import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Imports an edited category workbook (.xlsx) or CSV: every row is checked, then all of it is applied
// in one transaction, or nothing when a row has a problem (the answer lists them by row).
export async function POST(request: NextRequest) {
  return passThrough(request, '/categories/import');
}
