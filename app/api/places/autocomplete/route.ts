import { NextRequest, NextResponse } from 'next/server';
import { placesEnabled, suggestPlaces } from '@/lib/server/places';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// GET /api/places/autocomplete?q=…&session=…: places in Pakistan for the checkout's location search
// (Google Places, asked here so the key stays on the server). Anyone may ask, within a rate limit.
export async function GET(request: NextRequest) {
  if (!placesEnabled()) return NextResponse.json({ enabled: false, suggestions: [] });
  const limited = await limitRequest(request, RATE_RULES.placesIp);
  if (limited) return limited;
  const params = request.nextUrl.searchParams;
  try {
    const suggestions = await suggestPlaces(params.get('q') ?? '', params.get('session'));
    return NextResponse.json({ enabled: true, suggestions });
  } catch (error) {
    console.error('[places] autocomplete failed', error);
    return NextResponse.json({ message: "Place search isn't working right now. Please set your location on the map." }, { status: 502 });
  }
}
