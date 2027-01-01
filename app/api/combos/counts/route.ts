import { NextRequest, NextResponse } from 'next/server';
import { comboService } from '@/lib/services';

const MAX_CARDS = 200;

/**
 * GET /api/combos/counts?cardUniqueIds=a,b,c — how many combos each card is
 * filed under. Public; cards with none are left out. Used for the badges on
 * /tags card tiles.
 */
export async function GET(request: NextRequest) {
  const raw = new URL(request.url).searchParams.get('cardUniqueIds') ?? '';
  const ids = [...new Set(raw.split(',').map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return NextResponse.json({ success: true, data: {} });
  if (ids.length > MAX_CARDS) {
    return NextResponse.json({ error: `Ask about ${MAX_CARDS} cards at most` }, { status: 400 });
  }
  const result = await comboService.countCombosByCard(ids);
  if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
  return NextResponse.json({ success: true, data: result.data });
}
