// GET /api/results/matrix — the signed-in player's matchup tallies (per deck,
// hero played, format, opposing hero) plus how to show each hero. The page
// builds the matrix from these (lib/results/matchup-matrix.ts), so switching
// grouping, format or sort needs no second request.
import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/multi-auth';
import { gameResultsService, printingsService } from '@/lib/services';
import { describeHero } from '@/lib/results/hero-display';

export interface MatrixHero {
  name: string;
  portraitUrl: string | null;
  /** The portrait is a whole card image (no stylized portrait) and needs cropping. */
  isCardArt: boolean;
  /** Lowercase class / talent names — the page filters opposing heroes by them. */
  classes: string[];
  talents: string[];
}

export async function GET(request: NextRequest) {
  try {
    const authResult = await authenticateRequest(request, {});
    if (!authResult.success || !authResult.userId) {
      return NextResponse.json({ error: authResult.error || 'Authentication required' }, { status: 401 });
    }

    // ?days=N limits the tallies to games from the last N days; absent = all time.
    const days = Number(request.nextUrl.searchParams.get('days'));
    const since = Number.isInteger(days) && days > 0
      ? new Date(Date.now() - days * 24 * 60 * 60 * 1000)
      : undefined;

    const result = await gameResultsService.getMatchupTalliesForUser(
      authResult.userId,
      since ? { since } : {},
    );
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    const heroIds = new Set<string>();
    for (const t of result.data) {
      heroIds.add(t.playerHero);
      heroIds.add(t.opponentHero);
    }
    const described = [...heroIds].map(describeHero);

    // Heroes without a stylized portrait show their card art instead.
    const needCardArt = described.filter((h) => !h.portraitUrl && h.cardUniqueId);
    const cardArt = new Map<string, string>();
    if (needCardArt.length > 0) {
      const summaries = await printingsService.getCardSummariesByUniqueIds(
        needCardArt.map((h) => h.cardUniqueId!),
      );
      if (summaries.success) {
        for (const s of summaries.data) {
          if (s.representativeImageUrl) cardArt.set(s.cardUniqueId, s.representativeImageUrl);
        }
      }
    }

    const heroes: Record<string, MatrixHero> = {};
    for (const h of described) {
      const art = h.cardUniqueId ? cardArt.get(h.cardUniqueId) : undefined;
      heroes[h.id] = {
        name: h.name,
        portraitUrl: h.portraitUrl ?? art ?? null,
        isCardArt: !h.portraitUrl && !!art,
        classes: h.classes,
        talents: h.talents,
      };
    }

    return NextResponse.json({ success: true, data: { tallies: result.data, heroes } });
  } catch (error) {
    console.error('[ResultsMatrix] Error:', error);
    return NextResponse.json({ error: 'Failed to load matchup results' }, { status: 500 });
  }
}
