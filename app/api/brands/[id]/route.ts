import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// A brand: anyone may open one (by its slug); only admins change or delete one (by its id).
type Context = { params: Promise<{ id: string }> };

const path = async ({ params }: Context) => `/brands/${encodeURIComponent((await params).id)}`;

export async function GET(request: NextRequest, context: Context) {
  return passThrough(request, await path(context));
}

export async function PUT(request: NextRequest, context: Context) {
  return passThrough(request, await path(context));
}

export async function DELETE(request: NextRequest, context: Context) {
  return passThrough(request, await path(context));
}
