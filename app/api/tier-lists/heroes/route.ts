// GET /api/tier-lists/heroes?format=cc — every hero a tier list of that format
// can hold (adult cards for Classic Constructed / Living Legend, young for the
// rest), with how to show each. The list editor's pool. Public: roster data.
import { NextRequest, NextResponse } from 'next/server';
import { TIER_LIST_FORMATS, tierListHeroIds, type TierListFormat } from '@/lib/tier-lists/tier-list';
import { describeHeroesForDisplay } from '../../results/_heroes';

export async function GET(request: NextRequest) {
  const format = (request.nextUrl.searchParams.get('format') ?? 'cc') as TierListFormat;
  if (!TIER_LIST_FORMATS.includes(format)) {
    return NextResponse.json({ error: `Unknown format. Use one of: ${TIER_LIST_FORMATS.join(', ')}` }, { status: 400 });
  }
  const heroes = await describeHeroesForDisplay(tierListHeroIds(format));
  return NextResponse.json({ success: true, data: { heroes } });
}
