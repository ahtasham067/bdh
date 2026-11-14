import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The category workbook (.xlsx): every live category, to edit in Excel and import back.
export async function GET(request: NextRequest) {
  return passThrough(request, '/categories/export');
}
