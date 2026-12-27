/**
 * Route unit tests for GET /api/results/matrix — the signed-in player's
 * matchup tallies plus how to show each hero. Mocked services, no DB.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services', () => ({
  gameResultsService: { getMatchupTalliesForUser: vi.fn() },
  printingsService: { getCardSummariesByUniqueIds: vi.fn() },
}));
vi.mock('@/lib/auth/multi-auth', () => ({ authenticateRequest: vi.fn() }));

// Import AFTER mocks (vi.mock is hoisted)
import { GET } from './route';
import { gameResultsService, printingsService } from '@/lib/services';
import { authenticateRequest } from '@/lib/auth/multi-auth';
import { describeHero } from '@/lib/results/hero-display';
import { YOUNG_HERO_INFO } from '@/lib/fab-constants/heroes';
import { toTalisharIdentifier } from '@/lib/utils';

const mockTallies = vi.mocked(gameResultsService.getMatchupTalliesForUser);
const mockSummaries = vi.mocked(printingsService.getCardSummariesByUniqueIds);
const mockAuth = vi.mocked(authenticateRequest);

const makeReq = (qs = '') => new NextRequest(`http://localhost/api/results/matrix${qs}`, { method: 'GET' });

const tally = {
  deckPublicId: 'd1', deckName: 'Deck', playerHero: 'viserai', format: 'silver_age',
  opponentHero: 'kano', games: 3, wins: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockSummaries.mockResolvedValue({ success: true, data: [] } as any);
});

describe('GET /api/results/matrix', () => {
  it('401s when not signed in', async () => {
    mockAuth.mockResolvedValue({ success: false, error: 'nope' } as any);
    const res = await GET(makeReq());
    expect(res.status).toBe(401);
    expect(mockTallies).not.toHaveBeenCalled();
  });

  it("returns the caller's own tallies", async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
    mockTallies.mockResolvedValue({ success: true, data: [tally] } as any);
    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    expect(mockTallies).toHaveBeenCalledWith('u1', {});
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.tallies).toEqual([tally]);
  });

  it("sends each hero's class and talent, for the opposing-hero filter", async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
    mockTallies.mockResolvedValue({ success: true, data: [{ ...tally, opponentHero: 'nuu_alluring_desire' }] } as any);
    const body = await (await GET(makeReq())).json();
    expect(body.data.heroes.nuu_alluring_desire).toMatchObject({ classes: ['assassin'], talents: ['mystic'] });
    expect(body.data.heroes.viserai).toMatchObject({ classes: ['runeblade'] });
  });

  it('describes every hero in the tallies, on either side', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
    mockTallies.mockResolvedValue({ success: true, data: [tally] } as any);
    const body = await (await GET(makeReq())).json();
    expect(Object.keys(body.data.heroes).sort()).toEqual(['kano', 'viserai']);
    expect(body.data.heroes.viserai).toMatchObject({ name: 'Viserai', portraitUrl: expect.stringMatching(/\/viserai\/public$/) });
  });

  it('falls back to the hero card image when a hero has no stylized portrait', async () => {
    // A roster hero we know the card of but have no portrait file for.
    const plain = Object.keys(YOUNG_HERO_INFO)
      .map((key) => describeHero(toTalisharIdentifier(key)))
      .find((h) => h.cardUniqueId && !h.portraitUrl);
    expect(plain, 'every young hero has a portrait now — pick another fixture').toBeTruthy();

    mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
    mockTallies.mockResolvedValue({
      success: true,
      data: [{ ...tally, playerHero: plain!.id, opponentHero: 'some_new_hero' }],
    } as any);
    mockSummaries.mockResolvedValue({
      success: true,
      data: [{ cardUniqueId: plain!.cardUniqueId, representativeImageUrl: 'https://img/card' }],
    } as any);

    const body = await (await GET(makeReq())).json();
    expect(mockSummaries).toHaveBeenCalledWith([plain!.cardUniqueId]);
    expect(body.data.heroes[plain!.id]).toMatchObject({ portraitUrl: 'https://img/card', isCardArt: true });
    expect(body.data.heroes.some_new_hero).toEqual({
      name: 'Some New Hero', portraitUrl: null, isCardArt: false, classes: [], talents: [],
    });
  });

  it('days=N asks for games from the last N days only', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
    mockTallies.mockResolvedValue({ success: true, data: [] } as any);
    const before = Date.now();
    await GET(makeReq('?days=42'));
    const since = (mockTallies.mock.calls[0][1] as { since: Date }).since;
    const expected = before - 42 * 24 * 60 * 60 * 1000;
    expect(Math.abs(since.getTime() - expected)).toBeLessThan(5000);
  });

  it('ignores a days value that is not a positive whole number', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
    mockTallies.mockResolvedValue({ success: true, data: [] } as any);
    for (const qs of ['?days=abc', '?days=-5', '?days=0']) {
      mockTallies.mockClear();
      await GET(makeReq(qs));
      expect(mockTallies).toHaveBeenCalledWith('u1', {});
    }
  });

  it('500s when the service fails', async () => {
    mockAuth.mockResolvedValue({ success: true, userId: 'u1' } as any);
    mockTallies.mockResolvedValue({ success: false, error: 'boom' } as any);
    const res = await GET(makeReq());
    expect(res.status).toBe(500);
  });
});
