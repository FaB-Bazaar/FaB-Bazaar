/**
 * Integration test: createGameResult tells games apart by whichever id Talishar sends.
 *
 * Regression for 2026-11-29 → 2026-12-18: Talishar began sending `gameGUID: ""`
 * on every game, with the per-game identifier moved to `gameID` (a 64-char hash).
 * The empty string was stored as the dedupe key, so the unique index on
 * (deck_id, talishar_game_guid) let each deck keep ONE game and silently dropped
 * every later one. Prod kept 9 games on 9 decks in three weeks.
 *
 * Runs against the real local Postgres (requires POSTGRES_URL in .env.local).
 */

import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, decks, gameResults } from '@/lib/postgres/schema';
import { PostgresGameResultsService } from './PostgresGameResultsService';
import type { TalisharGamePayload, TalisharDeckPayload } from './PostgresGameResultsService';

const service = new PostgresGameResultsService();

let testUserId: string;
let deckId: string;

beforeEach(async () => {
  testUserId = crypto.randomUUID();
  deckId = crypto.randomUUID();
  await db.insert(users).values({ id: testUserId, username: `test-${testUserId}` });
  await db.insert(decks).values({
    id: deckId,
    publicId: `t-${crypto.randomUUID().slice(0, 8)}`,
    userId: testUserId,
    name: 'Dedupe',
  });
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, testUserId));
});

const self = {
  result: 1,
  playerHero: 'dash_io',
  opposingHero: 'fang_dracai_of_blades',
  character: [{ cardId: 'dash_io', numCopies: 1 }],
  cardResults: [{ cardId: 'boom_grenade_red', played: 1 }],
} as TalisharDeckPayload;

/** The shape Talishar has sent since 2026-11-29: hashed gameID, empty gameGUID. */
function hashedPayload(gameToken: string): TalisharGamePayload {
  return { gameID: gameToken, gameGUID: '', format: '1', conceded: false, deck1: self };
}

const token = () => crypto.randomUUID().replace(/-/g, '').repeat(2);

async function savedCount() {
  const rows = await db.select().from(gameResults).where(eq(gameResults.deckId, deckId));
  return rows.length;
}

describe('createGameResult — telling games apart', () => {
  it('saves two different games on one deck when Talishar sends an empty gameGUID', async () => {
    const first = await service.createGameResult(deckId, hashedPayload(token()), self);
    const second = await service.createGameResult(deckId, hashedPayload(token()), self);

    expect(first.success && second.success).toBe(true);
    expect(await savedCount()).toBe(2);
  });

  it('still saves the same game only once when it is delivered twice', async () => {
    const payload = hashedPayload(token());
    await service.createGameResult(deckId, payload, self);
    await service.createGameResult(deckId, payload, self);

    expect(await savedCount()).toBe(1);
  });

  it('never stores an empty string as the dedupe key', async () => {
    await service.createGameResult(deckId, hashedPayload(token()), self);
    await service.createGameResult(deckId, { gameID: '', gameGUID: '', format: '1', deck1: self }, self);
    await service.createGameResult(deckId, { gameID: '', gameGUID: '', format: '1', deck1: self }, self);

    const rows = await db.select().from(gameResults).where(eq(gameResults.deckId, deckId));
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.talisharGameGuid === '')).toHaveLength(0);
  });

  it('keeps using the real gameGUID when Talishar sends one', async () => {
    const guid = crypto.randomUUID();
    const res = await service.createGameResult(
      deckId,
      { gameID: '3351179', gameGUID: guid, format: '1', deck1: self },
      self,
    );
    if (!res.success) throw new Error(res.error);
    expect(res.data.talisharGameGuid).toBe(guid);
  });
});
