/**
 * Integration tests: PostgresDeckService deck versions — saveDeckVersion /
 * listDeckVersions / getDeckVersion. A version is an immutable copy of the
 * deck's cards; the live deck (deck_cards) is never touched by saving one.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '@/lib/postgres/db';
import { users, decks, deckCards, deckVersions, printings, cards } from '@/lib/postgres/schema';
import { PostgresDeckService } from './PostgresDeckService';
import { DECK_VERSION_EMPTY, DECK_VERSION_NOT_EDITABLE, DECK_VERSION_NOT_FOUND, versionFingerprint } from '@/lib/deck/deck-versions';

const service = new PostgresDeckService();

// Three real printings of three different pitched cards (FK targets).
let fixtures: Array<{ printingId: string; cardUniqueId: string; name: string; pitch: number | null }>;

let ownerId: string;
let coOwnerId: string;
let strangerId: string;
let deckId: string;
let publicId: string;

beforeAll(async () => {
  fixtures = await db
    .selectDistinctOn([printings.cardUniqueId], {
      printingId: printings.printingId, cardUniqueId: printings.cardUniqueId, name: cards.displayName, pitch: cards.pitch,
    })
    .from(printings)
    .innerJoin(cards, eq(cards.cardUniqueId, printings.cardUniqueId))
    .where(and(eq(printings.language, 'en'), isNotNull(cards.pitch)))
    .orderBy(printings.cardUniqueId, printings.printingId)
    .limit(3);
  expect(fixtures).toHaveLength(3);
});

beforeEach(async () => {
  [ownerId, coOwnerId, strangerId] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  await db.insert(users).values([ownerId, coOwnerId, strangerId].map(id => ({ id, username: `test-${id}` })));
  deckId = nanoid(21);
  publicId = nanoid(21);
  await db.insert(decks).values({
    id: deckId, publicId, userId: ownerId, name: 'Versioned', slug: `slug-${publicId}`,
    format: 'Classic Constructed', heroName: 'Test Hero', visibility: 'private', coOwners: [coOwnerId],
  });
  await db.insert(deckCards).values([
    { id: nanoid(21), deckId, printingId: fixtures[0].printingId, quantity: 3, category: 'maindeck' },
    { id: nanoid(21), deckId, printingId: fixtures[1].printingId, quantity: 2, category: 'inventory' },
  ]);
});

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, [ownerId, coOwnerId, strangerId]));
});

const liveCards = () =>
  db.select({ printingId: deckCards.printingId, quantity: deckCards.quantity, category: deckCards.category })
    .from(deckCards).where(eq(deckCards.deckId, deckId)).orderBy(deckCards.printingId);
const setQuantity = (printingId: string, quantity: number) =>
  db.update(deckCards).set({ quantity }).where(and(eq(deckCards.deckId, deckId), eq(deckCards.printingId, printingId)));

describe('saveDeckVersion', () => {
  it('saves version 1 with the deck\'s cards, names and pitch, and leaves the live deck alone', async () => {
    const before = await liveCards();
    const r = await service.saveDeckVersion(publicId, ownerId, { label: 'Before the Calling' });
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.created).toBe(true);
    expect(r.data.version.versionNumber).toBe(1);
    expect(r.data.version.label).toBe('Before the Calling');
    expect(r.data.version.counts).toMatchObject({ maindeck: 3, inventory: 2, equipment: 0 });

    const stored = await service.getDeckVersion(publicId, ownerId, 1);
    expect(stored.success && stored.data?.snapshot).toMatchObject({ name: 'Versioned', format: 'Classic Constructed', heroName: 'Test Hero' });
    const snapshotCards = stored.success ? stored.data!.snapshot.cards : [];
    expect(snapshotCards).toEqual(expect.arrayContaining([
      { printingId: fixtures[0].printingId, cardUniqueId: fixtures[0].cardUniqueId, name: fixtures[0].name, pitch: fixtures[0].pitch, quantity: 3, category: 'maindeck' },
      { printingId: fixtures[1].printingId, cardUniqueId: fixtures[1].cardUniqueId, name: fixtures[1].name, pitch: fixtures[1].pitch, quantity: 2, category: 'inventory' },
    ]));
    expect(snapshotCards).toHaveLength(2);
    expect(await liveCards()).toEqual(before);
  });

  it('numbers versions 1, 2, 3 as the deck changes', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 2);
    const second = await service.saveDeckVersion(publicId, ownerId, {});
    await db.insert(deckCards).values({ id: nanoid(21), deckId, printingId: fixtures[2].printingId, quantity: 1, category: 'maindeck' });
    const third = await service.saveDeckVersion(publicId, ownerId, {});
    expect(second.success && second.data.version.versionNumber).toBe(2);
    expect(third.success && third.data.version.versionNumber).toBe(3);
  });

  it('does not save a second copy when nothing changed since the last version', async () => {
    await service.saveDeckVersion(publicId, ownerId, { label: 'first' });
    const again = await service.saveDeckVersion(publicId, ownerId, { label: 'second' });
    expect(again.success).toBe(true);
    if (!again.success) return;
    expect(again.data.created).toBe(false);
    expect(again.data.version.versionNumber).toBe(1);
    expect(again.data.version.label).toBe('first');
    const rows = await db.select({ n: sql<number>`count(*)::int` }).from(deckVersions).where(eq(deckVersions.deckId, deckId));
    expect(rows[0].n).toBe(1);
  });

  it('does not save a list that matches an OLDER version — it answers with that version', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 2);
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 3);
    const back = await service.saveDeckVersion(publicId, ownerId, {});
    expect(back.success && back.data.created).toBe(false);
    expect(back.success && back.data.version.versionNumber).toBe(1);
  });

  it('marks the saved (or matched) version as the one the deck is being worked from', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 2);
    await service.saveDeckVersion(publicId, ownerId, {});
    let deck = await service.findById(deckId, ownerId);
    expect(deck.success && deck.data?.workingFromVersion).toBe(2);
    await setQuantity(fixtures[0].printingId, 3);
    await service.saveDeckVersion(publicId, ownerId, {});
    deck = await service.findById(deckId, ownerId);
    expect(deck.success && deck.data?.workingFromVersion).toBe(1);
  });

  it('lists each version with the same fingerprint the browser computes', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    const list = await service.listDeckVersions(publicId, ownerId);
    const one = await service.getDeckVersion(publicId, ownerId, 1);
    expect(list.success && one.success).toBe(true);
    if (!list.success || !one.success) return;
    expect(list.data[0].fingerprint).toBe(versionFingerprint(one.data!.snapshot.cards));
  });

  it('keeps an old version unchanged when the deck is edited afterwards', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 1);
    const v1 = await service.getDeckVersion(publicId, ownerId, 1);
    const card = v1.success ? v1.data!.snapshot.cards.find(c => c.printingId === fixtures[0].printingId) : null;
    expect(card?.quantity).toBe(3);
  });

  it('lets a co-owner save', async () => {
    const r = await service.saveDeckVersion(publicId, coOwnerId, {});
    expect(r.success && r.data.created).toBe(true);
  });

  it('refuses anyone else and saves nothing', async () => {
    const r = await service.saveDeckVersion(publicId, strangerId, {});
    expect(r.success).toBe(false);
    const rows = await db.select({ id: deckVersions.id }).from(deckVersions).where(eq(deckVersions.deckId, deckId));
    expect(rows).toHaveLength(0);
  });

  it('refuses an empty deck', async () => {
    await db.delete(deckCards).where(eq(deckCards.deckId, deckId));
    const r = await service.saveDeckVersion(publicId, ownerId, {});
    expect(r.success).toBe(false);
  });
});

describe('listDeckVersions', () => {
  it('lists newest first with counts, and without the card payload', async () => {
    await service.saveDeckVersion(publicId, ownerId, { label: 'one' });
    await setQuantity(fixtures[0].printingId, 2);
    await service.saveDeckVersion(publicId, ownerId, { label: 'two' });
    const r = await service.listDeckVersions(publicId, ownerId);
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.map(v => [v.versionNumber, v.label, v.counts.maindeck])).toEqual([[2, 'two', 2], [1, 'one', 3]]);
    expect(r.data[0]).not.toHaveProperty('snapshot');
    expect(typeof r.data[0].createdAt).toBe('string');
  });

  it('is empty for a deck with no versions', async () => {
    const r = await service.listDeckVersions(publicId, ownerId);
    expect(r.success && r.data).toEqual([]);
  });

  it('refuses someone who cannot edit the deck', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    expect((await service.listDeckVersions(publicId, strangerId)).success).toBe(false);
  });
});

describe('getDeckVersion', () => {
  it('returns null for a version number the deck does not have', async () => {
    const r = await service.getDeckVersion(publicId, ownerId, 7);
    expect(r.success && r.data).toBeNull();
  });

  it('refuses someone who cannot edit the deck', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    expect((await service.getDeckVersion(publicId, strangerId, 1)).success).toBe(false);
  });
});

describe('deleting the deck', () => {
  it('removes its versions', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await db.delete(decks).where(eq(decks.id, deckId));
    const rows = await db.select({ id: deckVersions.id }).from(deckVersions).where(eq(deckVersions.deckId, deckId));
    expect(rows).toHaveLength(0);
  });
});

describe('getDeckVersionAsDeck', () => {
  it('returns the version as a deck: its cards in their zones with full card details', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    const r = await service.getDeckVersionAsDeck(publicId, ownerId, 1);
    expect(r.success).toBe(true);
    if (!r.success || !r.data) throw new Error('no deck');
    expect(r.data.publicId).toBe(publicId);
    expect(r.data.format).toBe('Classic Constructed');
    expect(r.data.heroName).toBe('Test Hero');
    expect(r.data.maindeck).toHaveLength(1);
    expect(r.data.maindeck[0]).toMatchObject({
      printingId: fixtures[0].printingId,
      quantity: 3,
      printingDetails: { display_name: fixtures[0].name, card_unique_id: fixtures[0].cardUniqueId, pitch: fixtures[0].pitch },
    });
    expect(r.data.maindeck[0].printingDetails?.set).toBeTruthy();
    expect(r.data.inventory.map(c => [c.printingId, c.quantity])).toEqual([[fixtures[1].printingId, 2]]);
    expect(r.data.equipment).toEqual([]);
    expect(r.data.maindeckCount).toBe(3);
  });

  it('still shows a card that has since been taken out of the deck, at its saved quantity', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await db.delete(deckCards).where(and(eq(deckCards.deckId, deckId), eq(deckCards.printingId, fixtures[0].printingId)));
    await setQuantity(fixtures[1].printingId, 1);
    const r = await service.getDeckVersionAsDeck(publicId, ownerId, 1);
    if (!r.success || !r.data) throw new Error('no deck');
    expect(r.data.maindeck.map(c => [c.printingId, c.quantity])).toEqual([[fixtures[0].printingId, 3]]);
    expect(r.data.inventory.map(c => [c.printingId, c.quantity])).toEqual([[fixtures[1].printingId, 2]]);
  });

  it('uses the format and hero the version was saved with', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await db.update(decks).set({ format: 'Blitz', heroName: 'Someone Else' }).where(eq(decks.id, deckId));
    const r = await service.getDeckVersionAsDeck(publicId, ownerId, 1);
    expect(r.success && r.data?.format).toBe('Classic Constructed');
    expect(r.success && r.data?.heroName).toBe('Test Hero');
  });

  it('never changes the live deck', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 1);
    const before = await liveCards();
    await service.getDeckVersionAsDeck(publicId, ownerId, 1);
    expect(await liveCards()).toEqual(before);
  });

  it('returns null for a version number the deck does not have', async () => {
    const r = await service.getDeckVersionAsDeck(publicId, ownerId, 4);
    expect(r.success && r.data).toBeNull();
  });

  it('refuses someone who cannot edit the deck', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    expect((await service.getDeckVersionAsDeck(publicId, strangerId, 1)).success).toBe(false);
  });
});

describe('editFromVersion', () => {
  const zones = async () => (await liveCards()).map(r => [r.printingId, r.category, r.quantity]);

  it('puts the version\'s cards, format and hero back into the deck and works from that version', async () => {
    await service.saveDeckVersion(publicId, ownerId, { label: 'main' });
    const v1 = await zones();
    // Brew on: different cards, format and hero, then save that as version 2.
    await db.delete(deckCards).where(eq(deckCards.deckId, deckId));
    await db.insert(deckCards).values({ id: nanoid(21), deckId, printingId: fixtures[2].printingId, quantity: 1, category: 'maindeck' });
    await db.update(decks).set({ format: 'Blitz', heroName: 'Other Hero' }).where(eq(decks.id, deckId));
    await service.saveDeckVersion(publicId, ownerId, { label: 'spicy' });

    const r = await service.editFromVersion(publicId, ownerId, 1);
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data).toMatchObject({ versionNumber: 1, savedFirst: null, missing: [] });
    expect(await zones()).toEqual(v1);
    const deck = await service.findById(deckId, ownerId);
    expect(deck.success && deck.data).toMatchObject({ format: 'Classic Constructed', heroName: 'Test Hero', workingFromVersion: 1 });
  });

  it('saves unsaved changes as a new version first, so nothing is lost', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 1);

    const r = await service.editFromVersion(publicId, ownerId, 1);
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.savedFirst?.versionNumber).toBe(2);
    expect(r.data.savedFirst?.label).toMatch(/before .*version 1/i);
    const v2 = await service.getDeckVersion(publicId, ownerId, 2);
    const kept = v2.success ? v2.data!.snapshot.cards.find(c => c.printingId === fixtures[0].printingId) : null;
    expect(kept?.quantity).toBe(1);
    // and the deck is back to version 1
    const row = (await liveCards()).find(c => c.printingId === fixtures[0].printingId);
    expect(row?.quantity).toBe(3);
  });

  it('keeps a card\'s note when the card stays in the same zone', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await db.update(deckCards).set({ notes: 'keep me' }).where(and(eq(deckCards.deckId, deckId), eq(deckCards.printingId, fixtures[0].printingId)));
    await setQuantity(fixtures[1].printingId, 1);
    await service.editFromVersion(publicId, ownerId, 1);
    const [row] = await db.select({ notes: deckCards.notes }).from(deckCards)
      .where(and(eq(deckCards.deckId, deckId), eq(deckCards.printingId, fixtures[0].printingId)));
    expect(row.notes).toBe('keep me');
  });

  it('leaves out a printing that no longer exists and names it', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await db.update(deckVersions).set({
      snapshot: sql`jsonb_set(${deckVersions.snapshot}, '{cards}', (${deckVersions.snapshot}->'cards') || ${JSON.stringify([{ printingId: 'gone-printing', cardUniqueId: null, name: 'Vanished Card', pitch: 1, quantity: 2, category: 'maindeck' }])}::jsonb)`,
    }).where(eq(deckVersions.deckId, deckId));
    const r = await service.editFromVersion(publicId, ownerId, 1);
    expect(r.success && r.data.missing).toEqual(['Vanished Card']);
    expect((await liveCards()).map(c => c.printingId)).not.toContain('gone-printing');
  });

  it('lets a co-owner do it', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    expect((await service.editFromVersion(publicId, coOwnerId, 1)).success).toBe(true);
  });

  it('refuses anyone else and changes nothing', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 1);
    const r = await service.editFromVersion(publicId, strangerId, 1);
    expect(r).toEqual({ success: false, error: DECK_VERSION_NOT_EDITABLE });
    expect((await liveCards()).find(c => c.printingId === fixtures[0].printingId)?.quantity).toBe(1);
  });

  it('answers not found for a version the deck does not have, and changes nothing', async () => {
    const before = await zones();
    const r = await service.editFromVersion(publicId, ownerId, 9);
    expect(r).toEqual({ success: false, error: DECK_VERSION_NOT_FOUND });
    expect(await zones()).toEqual(before);
  });
});

describe('updateDeckVersion', () => {
  it('overwrites the version with the deck\'s cards, format and hero, keeping its number and note', async () => {
    await service.saveDeckVersion(publicId, ownerId, { label: 'main' });
    await setQuantity(fixtures[0].printingId, 1);
    await db.update(decks).set({ format: 'Blitz', heroName: 'Other Hero' }).where(eq(decks.id, deckId));

    const r = await service.updateDeckVersion(publicId, ownerId, 1);
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data).toMatchObject({ versionNumber: 1, label: 'main' });
    expect(r.data.counts.maindeck).toBe(1);
    expect(typeof r.data.updatedAt).toBe('string');

    const v1 = await service.getDeckVersion(publicId, ownerId, 1);
    expect(v1.success && v1.data!.snapshot).toMatchObject({ format: 'Blitz', heroName: 'Other Hero' });
    expect(v1.success && v1.data!.snapshot.cards.find(c => c.printingId === fixtures[0].printingId)?.quantity).toBe(1);
    const list = await service.listDeckVersions(publicId, ownerId);
    expect(list.success && list.data.map(v => v.versionNumber)).toEqual([1]);
  });

  it('is what Talishar gets when Talishar plays that version', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await service.setTalisharVersion(publicId, ownerId, 1);
    await setQuantity(fixtures[0].printingId, 1);
    await service.updateDeckVersion(publicId, ownerId, 1);
    const played = await service.findTalisharDeck(publicId);
    const row = played.success ? played.data!.maindeck.find(c => c.printingId === fixtures[0].printingId) : null;
    expect(row?.quantity).toBe(1);
  });

  it('makes a later save of the same list answer with that version', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 1);
    await service.updateDeckVersion(publicId, ownerId, 1);
    const again = await service.saveDeckVersion(publicId, ownerId, {});
    expect(again.success && again.data).toMatchObject({ created: false, version: { versionNumber: 1 } });
  });

  it('marks the deck as worked from that version', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 2);
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 1);
    await service.updateDeckVersion(publicId, ownerId, 1);
    const deck = await service.findById(deckId, ownerId);
    expect(deck.success && deck.data?.workingFromVersion).toBe(1);
  });

  it('refuses anyone else, a missing version and an empty deck, changing nothing', async () => {
    await service.saveDeckVersion(publicId, ownerId, {});
    await setQuantity(fixtures[0].printingId, 1);
    expect(await service.updateDeckVersion(publicId, strangerId, 1)).toEqual({ success: false, error: DECK_VERSION_NOT_EDITABLE });
    expect(await service.updateDeckVersion(publicId, ownerId, 4)).toEqual({ success: false, error: DECK_VERSION_NOT_FOUND });
    await db.delete(deckCards).where(eq(deckCards.deckId, deckId));
    expect(await service.updateDeckVersion(publicId, ownerId, 1)).toEqual({ success: false, error: DECK_VERSION_EMPTY });
    const v1 = await service.getDeckVersion(publicId, ownerId, 1);
    expect(v1.success && v1.data!.snapshot.cards.find(c => c.printingId === fixtures[0].printingId)?.quantity).toBe(3);
  });
});
