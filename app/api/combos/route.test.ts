/**
 * Unit tests for /api/combos (list + create) and /api/combos/preview.
 * Services and the auth gate are mocked: this covers who gets in, what is
 * validated, and that a combo is built from the player's own game on the
 * server (never from a snapshot the browser sends).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import huntsman from '@/lib/articles/__fixtures__/combo-turn-huntsman.json';

vi.mock('@/lib/services', () => ({
  comboService: { listCombos: vi.fn(), createCombo: vi.fn(), lookupLoggedCards: vi.fn() },
  deckService: { findByPublicId: vi.fn() },
  gameResultsService: { getRawGamePayload: vi.fn() },
}));
vi.mock('@/app/api/combos/_auth', () => ({ resolveComboActor: vi.fn() }));

import { GET, POST } from './route';
import { GET as PREVIEW } from './preview/route';
import { comboService, deckService, gameResultsService } from '@/lib/services';
import { resolveComboActor } from '@/app/api/combos/_auth';

const mockList = vi.mocked(comboService.listCombos);
const mockCreate = vi.mocked(comboService.createCombo);
const mockLookup = vi.mocked(comboService.lookupLoggedCards);
const mockDeck = vi.mocked(deckService.findByPublicId);
const mockPayload = vi.mocked(gameResultsService.getRawGamePayload);
const mockGate = vi.mocked(resolveComboActor);

const combo = (overrides: Record<string, unknown> = {}) => ({
  id: 'c1', authorId: 'user-1', authorUsername: 'dc_cakes', title: 'T', description: null,
  heroId: 'maxx_the_hype_nitro', opponentHeroId: null, snapshot: { turn: 8, steps: [{}] },
  captions: [], printings: null, stepCards: null, cards: [],
  createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'),
  ...overrides,
});

const post = (body: unknown) =>
  new NextRequest('http://localhost/api/combos', {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  });

const validBody = { deckId: 'deck-pub', resultId: 'game-1', turn: 8, title: 'Five Mechanoid swings' };

beforeEach(() => {
  [mockList, mockCreate, mockLookup, mockDeck, mockPayload, mockGate].forEach((m) => { m.mockReset(); });
  mockGate.mockResolvedValue({ ok: true, actor: { userId: 'user-1', isSuperAdmin: false } });
  mockDeck.mockResolvedValue({ success: true, data: { _id: 'deck-internal', userId: 'user-1', name: 'Crankiest Maxx', coOwners: [] } } as any);
  mockPayload.mockResolvedValue({ success: true, data: huntsman } as any);
  mockLookup.mockResolvedValue({});
  mockCreate.mockImplementation(async (input: any) => ({ success: true, data: combo({ snapshot: input.snapshot, title: input.title }) }) as any);
});

describe('GET /api/combos', () => {
  it('is public: lists combos without asking who is calling', async () => {
    mockList.mockResolvedValue({ success: true, data: { items: [combo()], total: 1 } } as any);
    const res = await GET(new NextRequest('http://localhost/api/combos'));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(mockGate).not.toHaveBeenCalled();
    expect(json.data.total).toBe(1);
    expect(json.data.items[0]).toMatchObject({ id: 'c1', author: 'cakes', canEdit: false, canDelete: false });
    expect(JSON.stringify(json)).not.toContain('user-1');
  });

  it('passes the card, key, hero and paging filters on', async () => {
    mockList.mockResolvedValue({ success: true, data: { items: [], total: 0 } } as any);
    await GET(new NextRequest('http://localhost/api/combos?card=CARD1&key=1&hero=dash_io&limit=5&offset=10'));
    expect(mockList).toHaveBeenCalledWith({ cardUniqueId: 'CARD1', keyOnly: true, heroId: 'dash_io', limit: 5, offset: 10 });
  });

  it('passes a search text on', async () => {
    mockList.mockResolvedValue({ success: true, data: { items: [], total: 0 } } as any);
    await GET(new NextRequest('http://localhost/api/combos?q=hit%20the%20gas'));
    expect(mockList).toHaveBeenCalledWith(expect.objectContaining({ q: 'hit the gas' }));
  });

  it('reports a service failure as 500', async () => {
    mockList.mockResolvedValue({ success: false, error: 'boom' });
    const res = await GET(new NextRequest('http://localhost/api/combos'));
    expect(res.status).toBe(500);
  });
});

describe('POST /api/combos', () => {
  it('returns what the gate decided for someone who may not add combos', async () => {
    mockGate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) });
    const res = await POST(post(validBody));
    expect(res.status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...validBody, deckId: '' }],
    [{ ...validBody, resultId: undefined }],
    [{ ...validBody, turn: '8' }],
    [{ ...validBody, turn: 1.5 }],
    [{ ...validBody, title: '   ' }],
  ])('refuses an incomplete request %#', async (body) => {
    const res = await POST(post(body));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('answers 404 for a deck the player cannot see', async () => {
    mockDeck.mockResolvedValue({ success: true, data: null });
    expect((await POST(post(validBody))).status).toBe(404);
  });

  it('refuses a game from someone else’s deck', async () => {
    mockDeck.mockResolvedValue({ success: true, data: { _id: 'd', userId: 'another-user', name: 'X', coOwners: [] } } as any);
    const res = await POST(post(validBody));
    expect(res.status).toBe(403);
    expect(mockPayload).not.toHaveBeenCalled();
  });

  it('accepts a game from a deck the player co-owns', async () => {
    mockDeck.mockResolvedValue({ success: true, data: { _id: 'd', userId: 'another-user', name: 'X', coOwners: ['user-1'] } } as any);
    expect((await POST(post(validBody))).status).toBe(201);
  });

  it('says so when the game has no turn-by-turn record', async () => {
    mockPayload.mockResolvedValue({ success: true, data: null });
    const res = await POST(post(validBody));
    expect(res.status).toBe(422);
  });

  it('refuses a turn the player made no plays on', async () => {
    const res = await POST(post({ ...validBody, turn: 999 }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Turn 999/);
  });

  it('builds the turn from the game on the server and saves it under the caller', async () => {
    const res = await POST(post({ ...validBody, description: 'note', captions: ['first'] }));
    expect(res.status).toBe(201);
    expect(mockPayload).toHaveBeenCalledWith('game-1', 'deck-internal');
    const input = mockCreate.mock.calls[0][0] as any;
    expect(input).toMatchObject({
      authorId: 'user-1',
      title: 'Five Mechanoid swings',
      description: 'note',
      captions: ['first'],
      sourceResultId: 'game-1',
      sourceTurn: 8,
    });
    expect(input.snapshot.turn).toBe(8);
    expect(input.snapshot.steps.length).toBeGreaterThan(0);
    expect(input.snapshot.deckName).toBe('Crankiest Maxx');
    const json = await res.json();
    expect(json.data).toMatchObject({ id: 'c1', canEdit: true, canDelete: false });
  });

  it('ignores a snapshot or an author the browser sends', async () => {
    await POST(post({ ...validBody, authorId: 'victim', snapshot: { turn: 1, steps: [{ cardId: 'fake', name: '<b>x</b>' }] } }));
    const input = mockCreate.mock.calls[0][0] as any;
    expect(input.authorId).toBe('user-1');
    expect(input.snapshot.turn).toBe(8);
    expect(JSON.stringify(input.snapshot)).not.toContain('fake');
  });

  it('turns a rejected combo into 400', async () => {
    mockCreate.mockResolvedValue({ success: false, error: 'Title is too long', code: 'invalid' });
    expect((await POST(post(validBody))).status).toBe(400);
  });
});

describe('GET /api/combos/preview', () => {
  const preview = (query: string) => PREVIEW(new NextRequest(`http://localhost/api/combos/preview?${query}`));

  it('needs a signed-in player', async () => {
    mockGate.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'x' }, { status: 401 }) });
    expect((await preview('deckId=deck-pub&resultId=game-1')).status).toBe(401);
  });

  it('lists the turns of the game that can become a combo', async () => {
    const res = await preview('deckId=deck-pub&resultId=game-1');
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.turns.map((t: any) => t.turn)).toContain(8);
    expect(json.data.snapshot).toBeUndefined();
  });

  it('with a turn, returns that turn as it would be saved', async () => {
    const res = await preview('deckId=deck-pub&resultId=game-1&turn=8');
    const json = await res.json();
    expect(json.data.snapshot.turn).toBe(8);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('refuses someone else’s game', async () => {
    mockDeck.mockResolvedValue({ success: true, data: { _id: 'd', userId: 'another-user', name: 'X', coOwners: [] } } as any);
    expect((await preview('deckId=deck-pub&resultId=game-1')).status).toBe(403);
  });
});
