/**
 * Integration test for PostgresDeckService.getInventoryComparison matchBy modes.
 *
 * Proves that 'card' mode (the deckbuilding semantic) counts ANY printing of a
 * card you own toward the deck's requirement, whereas the default 'printing'
 * mode only accepts the exact printing the deck lists.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, binders, inventoryItems, printings, decks, deckCards } from '@/lib/postgres/schema';
import { PostgresDeckService } from './PostgresDeckService';

const service = new PostgresDeckService();

let printingA: string; // the printing the deck lists
let printingB: string; // a DIFFERENT printing of the same card
let sharedCardUniqueId: string; // the card both printings belong to

let testUserId: string;
let binderId: string;
let deckId: string;
let deckPublicId: string;

beforeAll(async () => {
  // A card (card_unique_id) with 2+ printings, whose representative printing
  // has a low price, a TCGplayer URL AND a stored image_url (so we can assert
  // those flow through).
  const grp = await db
    .select({ cuid: printings.cardUniqueId })
    .from(printings)
    .where(sql`${printings.tcgLow} is not null and ${printings.tcgplayerUrl} is not null and ${printings.imageUrl} is not null`)
    .groupBy(printings.cardUniqueId)
    .having(sql`count(*) >= 2`)
    .limit(1);
  if (grp.length === 0) throw new Error('Need a card with 2+ priced printings in DB');
  const ps = await db
    .select({ printingId: printings.printingId, tcgLow: printings.tcgLow, tcgplayerUrl: printings.tcgplayerUrl })
    .from(printings)
    .where(eq(printings.cardUniqueId, grp[0].cuid!))
    .orderBy(sql`${printings.tcgLow} is null, ${printings.tcgplayerUrl} is null`)
    .limit(2);
  printingA = ps[0].printingId; // priced representative
  printingB = ps[1].printingId;
  sharedCardUniqueId = grp[0].cuid!;
});

beforeEach(async () => {
  testUserId = crypto.randomUUID();
  binderId = crypto.randomUUID();
  deckId = crypto.randomUUID();
  deckPublicId = `t-${crypto.randomUUID().slice(0, 12)}`;

  await db.insert(users).values({ id: testUserId, username: `test-${testUserId}` });
  await db.insert(binders).values({ id: binderId, userId: testUserId, name: `B-${binderId}` });
  await db.insert(decks).values({ id: deckId, publicId: deckPublicId, userId: testUserId, name: 'Test Deck' });
  await db.insert(deckCards).values({ id: crypto.randomUUID(), deckId, printingId: printingA, quantity: 1, category: 'maindeck' });

  // The user owns printingB — a DIFFERENT printing of the same card.
  await db.insert(inventoryItems).values({
    id: crypto.randomUUID(), userId: testUserId, binderId, printingId: printingB, quantity: 1, forTrade: false,
  });
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, testUserId));
});

describe('getInventoryComparison matchBy', () => {
  it("default 'printing' mode: a different printing does NOT satisfy the slot (card is missing)", async () => {
    const res = await service.getInventoryComparison(deckPublicId, testUserId);
    expect(res.success).toBe(true);
    if (!res.success) return;
    const miss = res.data.missing.find((m) => m.printingId === printingA);
    expect(miss).toBeTruthy();
    expect(res.data.owned.length).toBe(0);
    // Missing entries carry low price + TCGplayer URL for the rail's buy link.
    expect(typeof miss!.tcgLow).toBe('number');
    expect(typeof miss!.tcgplayerUrl).toBe('string');
    // ...and the printing's stored image_url — Volzar renders it directly
    // (printing_id-keyed CDN URLs 404; images deleted 2026-07).
    expect(miss!.imageUrl).toMatch(/^http/);
    // Rows carry the card_unique_id so clients can build card-level maps.
    expect(miss!.cardUniqueId).toBe(sharedCardUniqueId);
  });

  it("'card' mode: owning any printing of the card satisfies the slot (card is owned)", async () => {
    const res = await service.getInventoryComparison(deckPublicId, testUserId, { matchBy: 'card' });
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.missing.length).toBe(0);
    // Representative printing = the one the deck lists.
    const ownedRow = res.data.owned.find((o) => o.printingId === printingA);
    expect(ownedRow).toBeTruthy();
    // Card mode keys rows by card — cardUniqueId is what clients map on.
    expect(ownedRow!.cardUniqueId).toBe(sharedCardUniqueId);
  });

  // The "Do I own this?" panel compares the PLAYABLE deck: the benched
  // maybe-pile and tokens are not cards you need to own to build it.
  it('playableOnly leaves benched cards and tokens out of what is needed', async () => {
    const other = await db.execute(sql`
      SELECT printing_id FROM printings
      WHERE card_unique_id <> ${sharedCardUniqueId} AND tcg_low > 0 AND language = 'en'
      ORDER BY printing_id LIMIT 2`);
    const [benchedPrinting, tokenPrinting] = (other.rows as Array<{ printing_id: string }>).map((r) => r.printing_id);
    await db.insert(deckCards).values([
      { id: crypto.randomUUID(), deckId, printingId: benchedPrinting, quantity: 3, category: 'benched' },
      { id: crypto.randomUUID(), deckId, printingId: tokenPrinting, quantity: 2, category: 'tokens' },
    ]);

    const all = await service.getInventoryComparison(deckPublicId, testUserId, { matchBy: 'card' });
    const playable = await service.getInventoryComparison(deckPublicId, testUserId, { matchBy: 'card', playableOnly: true });
    expect(all.success && playable.success).toBe(true);
    if (!all.success || !playable.success) return;
    expect(all.data.summary.totalNeeded).toBe(6);
    expect(playable.data.summary.totalNeeded).toBe(1);
    expect(playable.data.missing).toEqual([]);
    expect(playable.data.owned.map((o) => o.printingId)).toEqual([printingA]);
  });

  // The Decks to Beat "Do I own this?" panel links each card to the cheapest
  // printing and prices the gap at it, not at whatever printing the deck lists.
  it("every row names the card's cheapest priced English printing", async () => {
    const cheapest = await db.execute(sql`
      SELECT printing_id, tcg_low FROM printings
      WHERE card_unique_id = ${sharedCardUniqueId} AND language = 'en' AND tcg_low > 0
      ORDER BY tcg_low ASC, printing_id ASC LIMIT 1`);
    const expected = cheapest.rows[0] as { printing_id: string; tcg_low: number } | undefined;
    if (!expected) throw new Error('Fixture card has no priced English printing');

    for (const matchBy of ['card', 'printing'] as const) {
      const res = await service.getInventoryComparison(deckPublicId, testUserId, { matchBy });
      expect(res.success).toBe(true);
      if (!res.success) return;
      const row = [...res.data.owned, ...res.data.partial, ...res.data.missing].find((r) => r.printingId === printingA);
      expect(row!.cheapestPrintingId).toBe(expected.printing_id);
      expect(row!.cheapestTcgLow).toBeCloseTo(Number(expected.tcg_low), 2);
    }
  });
});
