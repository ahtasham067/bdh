import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/server/supabase';

// For uptime monitors (it replaced Rails' `/up` and `/`): reports whether the database answers.
export async function GET() {
  try {
    const { error } = await supabaseAdmin().from('categories').select('id', { head: true, count: 'exact' });
    if (error) throw error;
  } catch {
    return NextResponse.json({ status: 'error', message: 'Database unavailable' }, { status: 503 });
  }
  return NextResponse.json({ status: 'ok', message: 'Stationery Store API is running' });
}
