/**
 * Integration test for PostgresGameResultsService.getMatchupTalliesForUser —
 * the per-deck, per-opponent win/loss counts behind the "My Results" matrix.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, decks, gameResults } from '@/lib/postgres/schema';
import { PostgresGameResultsService } from './PostgresGameResultsService';

const service = new PostgresGameResultsService();

let testUserId: string;
let otherUserId: string;
let dashDeckPublicId: string;
let manualDeckPublicId: string;
let dashDeckId: string;

const game = (
  deckId: string,
  result: 'win' | 'loss',
  opponentHero: string,
  format: string | null,
  playerHero: string | null,
) => ({ id: crypto.randomUUID(), deckId, result, opponentHero, format, playerHero });

beforeEach(async () => {
  testUserId = crypto.randomUUID();
  otherUserId = crypto.randomUUID();
  dashDeckId = crypto.randomUUID();
  const manualDeckId = crypto.randomUUID();
  const systemDeckId = crypto.randomUUID();
  const otherDeckId = crypto.randomUUID();
  const publicId = () => `t-${crypto.randomUUID().slice(0, 12)}`;
  dashDeckPublicId = publicId();
  manualDeckPublicId = publicId();

  await db.insert(users).values([
    { id: testUserId, username: `test-${testUserId}` },
    { id: otherUserId, username: `test-${otherUserId}` },
  ]);
  await db.insert(decks).values([
    { id: dashDeckId, publicId: dashDeckPublicId, userId: testUserId, name: 'Dash Deck', heroName: 'dash i/o' },
    { id: manualDeckId, publicId: manualDeckPublicId, userId: testUserId, name: 'Manual Deck', heroName: 'Bravo, Showstopper' },
    { id: systemDeckId, publicId: publicId(), userId: testUserId, name: 'Deck to Beat', isSystemDeck: true },
    { id: otherDeckId, publicId: publicId(), userId: otherUserId, name: 'Not Mine' },
  ]);

  await db.insert(gameResults).values([
    // Casual + competitive CC against Kano are ONE tally: 2 wins of 3.
    game(dashDeckId, 'win', 'kano', '0', 'dash_io'),
    game(dashDeckId, 'win', 'kano', '1', 'dash_io'),
    game(dashDeckId, 'loss', 'kano', '1', 'dash_io'),
    // Arakni ended the game transformed; it is still a game against Marionette.
    game(dashDeckId, 'loss', 'arakni_redback', '1', 'dash_io'),
    game(dashDeckId, 'win', 'arakni_marionette', '1', 'dash_io'),
    // The same deck in Silver Age is a separate tally.
    game(dashDeckId, 'win', 'kano', '14', 'dash_io'),
    // A game stored without the player's hero takes it from the deck.
    game(manualDeckId, 'loss', 'kano', null, null),
    // Reference decks and other people's games stay out.
    game(systemDeckId, 'win', 'kano', '0', 'dash_io'),
    game(otherDeckId, 'win', 'kano', '0', 'dash_io'),
  ]);
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, testUserId));
  await db.delete(users).where(eq(users.id, otherUserId));
});

describe('getMatchupTalliesForUser', () => {
  it('counts games and wins per deck, hero played, format and opposing hero', async () => {
    const res = await service.getMatchupTalliesForUser(testUserId);
    expect(res.success).toBe(true);
    if (!res.success) return;

    const find = (deck: string, format: string, opponent: string) =>
      res.data.find((t) => t.deckPublicId === deck && t.format === format && t.opponentHero === opponent);

    expect(find(dashDeckPublicId, 'cc', 'kano')).toEqual({
      deckPublicId: dashDeckPublicId, deckName: 'Dash Deck', playerHero: 'dash_io',
      format: 'cc', opponentHero: 'kano', games: 3, wins: 2,
    });
    expect(find(dashDeckPublicId, 'silver_age', 'kano')).toMatchObject({ games: 1, wins: 1 });
  });

  it('counts a transformed opposing hero as the hero that started the game', async () => {
    const res = await service.getMatchupTalliesForUser(testUserId);
    if (!res.success) throw new Error(res.error);
    expect(res.data.some((t) => t.opponentHero === 'arakni_redback')).toBe(false);
    expect(res.data.find((t) => t.opponentHero === 'arakni_marionette')).toMatchObject({ games: 2, wins: 1 });
  });

  it("uses the deck's hero when a game has no hero of its own", async () => {
    const res = await service.getMatchupTalliesForUser(testUserId);
    if (!res.success) throw new Error(res.error);
    expect(res.data.find((t) => t.deckPublicId === manualDeckPublicId)).toMatchObject({
      playerHero: 'bravo_showstopper', format: 'other', opponentHero: 'kano', games: 1, wins: 0,
    });
  });

  it("leaves out reference decks and other players' games", async () => {
    const res = await service.getMatchupTalliesForUser(testUserId);
    if (!res.success) throw new Error(res.error);
    const games = res.data.reduce((n, t) => n + t.games, 0);
    expect(games).toBe(7);
    expect(new Set(res.data.map((t) => t.deckPublicId))).toEqual(new Set([dashDeckPublicId, manualDeckPublicId]));
  });

  it('is an empty list for a player with no games', async () => {
    const res = await service.getMatchupTalliesForUser(otherUserId + '-nobody');
    expect(res).toEqual({ success: true, data: [] });
  });

  it('with a start date, counts only games played since then', async () => {
    const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
    await db.insert(gameResults).values([
      { ...game(dashDeckId, 'win', 'oldhim', '1', 'dash_io'), playedAt: daysAgo(60) },
      { ...game(dashDeckId, 'loss', 'oldhim', '1', 'dash_io'), playedAt: daysAgo(10) },
    ]);

    const recent = await service.getMatchupTalliesForUser(testUserId, { since: daysAgo(42) });
    if (!recent.success) throw new Error(recent.error);
    expect(recent.data.find((t) => t.opponentHero === 'oldhim')).toMatchObject({ games: 1, wins: 0 });

    const all = await service.getMatchupTalliesForUser(testUserId);
    if (!all.success) throw new Error(all.error);
    expect(all.data.find((t) => t.opponentHero === 'oldhim')).toMatchObject({ games: 2, wins: 1 });
  });
});
