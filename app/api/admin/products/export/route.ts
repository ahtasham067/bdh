import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The product workbook (.xlsx): every product and size, to edit in Excel and import back.
export async function GET(request: NextRequest) {
  return passThrough(request, `/products/export${request.nextUrl.search}`);
}
