import { NextRequest, NextResponse } from 'next/server';
import { placeDetails, placesEnabled } from '@/lib/server/places';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// GET /api/places/:id?session=…: a suggested place's location, address and city (Google Places).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!placesEnabled()) return NextResponse.json({ enabled: false }, { status: 404 });
  const limited = await limitRequest(request, RATE_RULES.placesIp);
  if (limited) return limited;
  try {
    const place = await placeDetails((await params).id, request.nextUrl.searchParams.get('session'));
    if (!place) return NextResponse.json({ message: 'That place could not be found. Please search again.' }, { status: 404 });
    return NextResponse.json(place);
  } catch (error) {
    console.error('[places] details failed', error);
    return NextResponse.json({ message: "Place search isn't working right now. Please set your location on the map." }, { status: 502 });
  }
}
