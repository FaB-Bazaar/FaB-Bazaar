// app/api/decks/events/route.ts - Get distinct events for featured decks in a month,
// or in the ?months= months ending with it (1–12, default 1)
import { NextRequest, NextResponse } from 'next/server';
import { deckService } from '@/lib/services';

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const month = parseInt(url.searchParams.get('month') || '', 10);
    const year = parseInt(url.searchParams.get('year') || '', 10);

    if (!month || !year) {
      return NextResponse.json(
        { success: false, error: 'month and year are required' },
        { status: 400 }
      );
    }

    const requestedMonths = parseInt(url.searchParams.get('months') || '', 10);
    const months = Math.min(12, Math.max(1, Number.isFinite(requestedMonths) ? requestedMonths : 1));

    const result = await deckService.getEventSummaries(year, month, months);

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 500 }
      );
    }

    const response = NextResponse.json({ success: true, data: result.data });
    response.headers.set(
      'Cache-Control',
      'public, max-age=60, stale-while-revalidate=120'
    );
    return response;
  } catch (error) {
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
