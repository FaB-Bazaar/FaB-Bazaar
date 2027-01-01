/**
 * Integration tests for PostgresComboService (real local Docker DB).
 *
 * The combo library (migration 0148): one turn of a recorded game saved once,
 * filed under the cards played in it. Any signed-in user adds and edits their
 * own; only an admin deletes.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { db } from '@/lib/postgres/db';
import { cards, combos, users } from '@/lib/postgres/schema';
import { eq, inArray } from 'drizzle-orm';
import { PostgresComboService } from './PostgresComboService';

const service = new PostgresComboService();

const LOGGED = ['throttle_red', 'teklo_trebuchet_2000_blue', 'hit_the_gas_blue', 'nitro_mechanoidc'];
let cardIdByTalishar: Record<string, string> = {};

let authorId: string;
let otherId: string;
let adminId: string;
const createdIds: string[] = [];

const author = () => ({ userId: authorId, isSuperAdmin: false });
const other = () => ({ userId: otherId, isSuperAdmin: false });
const admin = () => ({ userId: adminId, isSuperAdmin: true });

const snapshot = (overrides: Record<string, unknown> = {}) => ({
  turn: 8,
  result: 'win',
  lethal: true,
  hero: { cardId: 'maxx_the_hype_nitro', name: "Maxx 'The Hype' Nitro", imageUrl: null },
  opponent: { cardId: 'arakni_huntsman', name: 'Arakni, Huntsman', imageUrl: null },
  opponentLife: { start: 24, end: 0 },
  damage: { dealt: 24, threatened: 41 },
  steps: [
    {
      cardId: 'throttle_red', name: 'Throttle', imageUrl: null, kind: 'attack', outcome: 'no-hit',
      pitched: [{ cardId: 'teklo_trebuchet_2000_blue', name: 'Teklo Trebuchet 2000', pitch: 3, imageUrl: null }],
    },
    { cardId: 'hit_the_gas_blue', name: 'Hit the Gas', imageUrl: null, kind: 'action', pitched: [] },
    { cardId: 'nitro_mechanoidc', name: 'Nitro Mechanoid', imageUrl: null, kind: 'attack', outcome: 'lethal', pitched: [] },
  ],
  takenAt: '2026-11-28',
  deckName: 'Crankiest Maxx',
  ...overrides,
});

async function create(overrides: Record<string, unknown> = {}) {
  const result = await service.createCombo({
    authorId,
    title: 'Five Mechanoid swings',
    snapshot: snapshot() as any,
    ...overrides,
  });
  if (result.success) createdIds.push(result.data.id);
  return result;
}

beforeAll(async () => {
  const rows = await db
    .select({ id: cards.cardUniqueId, talishar: cards.talisharCardId })
    .from(cards)
    .where(inArray(cards.talisharCardId, ['throttle_red', 'teklo_trebuchet_2000_blue', 'hit_the_gas_blue', 'nitro_mechanoid', 'supercell_blue']));
  cardIdByTalishar = Object.fromEntries(rows.map((r) => [r.talishar!, r.id]));
  expect(Object.keys(cardIdByTalishar)).toHaveLength(5);
});

beforeEach(async () => {
  authorId = crypto.randomUUID();
  otherId = crypto.randomUUID();
  adminId = crypto.randomUUID();
  await db.insert(users).values([
    { id: authorId, username: `combo-author-${authorId}` },
    { id: otherId, username: `combo-other-${otherId}` },
    { id: adminId, username: `combo-admin-${adminId}`, isSuperAdmin: true },
  ]);
});

afterEach(async () => {
  if (createdIds.length) {
    await db.delete(combos).where(inArray(combos.id, createdIds));
    createdIds.length = 0;
  }
  await db.delete(users).where(inArray(users.id, [authorId, otherId, adminId]));
});

describe('createCombo', () => {
  it('saves the turn and files it under every card played or pitched', async () => {
    const result = await create({ description: 'Hit the Gas after the first swing.' });
    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.data.title).toBe('Five Mechanoid swings');
    expect(result.data.description).toBe('Hit the Gas after the first swing.');
    expect(result.data.authorId).toBe(authorId);
    expect(result.data.heroId).toBe('maxx_the_hype_nitro');
    expect(result.data.snapshot.steps).toHaveLength(3);
    expect(result.data.cards.map((c) => c.cardUniqueId)).toEqual([
      cardIdByTalishar.throttle_red,
      cardIdByTalishar.teklo_trebuchet_2000_blue,
      cardIdByTalishar.hit_the_gas_blue,
      // "nitro_mechanoidc" is how the log names the transformed Mechanoid
      cardIdByTalishar.nitro_mechanoid,
    ]);
    expect(result.data.cards.every((c) => c.isKey === false)).toBe(true);
    expect(result.data.cards[0].name).toBe('Throttle');
  });

  it('skips a logged card we have no card for, without failing', async () => {
    const snap = snapshot();
    (snap.steps as any[]).push({ cardId: 'zz_not_a_card_red', name: '?', imageUrl: null, kind: 'attack', pitched: [] });
    const result = await create({ snapshot: snap });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.cards).toHaveLength(LOGGED.length);
  });

  it('refuses a combo without a title', async () => {
    const result = await create({ title: '  ' });
    expect(result).toMatchObject({ success: false, code: 'invalid' });
  });

  it('refuses a snapshot with no steps', async () => {
    const result = await create({ snapshot: snapshot({ steps: [] }) });
    expect(result).toMatchObject({ success: false, code: 'invalid' });
  });

  it('gives back the existing combo when the same author saves the same game turn twice', async () => {
    const first = await create({ sourceResultId: 'game-1', sourceTurn: 8 });
    const second = await create({ sourceResultId: 'game-1', sourceTurn: 8, title: 'Again' });
    expect(first.success && second.success).toBe(true);
    if (!first.success || !second.success) return;
    expect(second.data.id).toBe(first.data.id);
    expect(second.data.title).toBe('Five Mechanoid swings');
  });
});

describe('getCombo', () => {
  it('returns the combo with its cards and the author name', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const found = await service.getCombo(created.data.id);
    expect(found.success).toBe(true);
    if (!found.success || !found.data) throw new Error('not found');
    expect(found.data.authorUsername).toBe(`combo-author-${authorId}`);
    expect(found.data.cards).toHaveLength(LOGGED.length);
  });

  it('returns null for an id that does not exist', async () => {
    expect(await service.getCombo('zz-missing')).toEqual({ success: true, data: null });
  });
});

describe('listCombos', () => {
  it('finds combos by a card in them', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const withCard = await service.listCombos({ cardUniqueId: cardIdByTalishar.hit_the_gas_blue, authorId });
    const without = await service.listCombos({ cardUniqueId: cardIdByTalishar.supercell_blue, authorId });
    expect(withCard.success && withCard.data.items.map((c) => c.id)).toEqual([created.data.id]);
    expect(withCard.success && withCard.data.total).toBe(1);
    expect(without.success && without.data.items).toEqual([]);
  });

  it('with keyOnly, lists a combo only under its key cards', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const before = await service.listCombos({ cardUniqueId: cardIdByTalishar.hit_the_gas_blue, keyOnly: true, authorId });
    expect(before.success && before.data.items).toEqual([]);

    await service.setComboCards(created.data.id, author(), [
      { cardUniqueId: cardIdByTalishar.hit_the_gas_blue, isKey: true },
      { cardUniqueId: cardIdByTalishar.nitro_mechanoid, isKey: false },
    ]);
    const after = await service.listCombos({ cardUniqueId: cardIdByTalishar.hit_the_gas_blue, keyOnly: true, authorId });
    const notKey = await service.listCombos({ cardUniqueId: cardIdByTalishar.nitro_mechanoid, keyOnly: true, authorId });
    expect(after.success && after.data.items.map((c) => c.id)).toEqual([created.data.id]);
    expect(notKey.success && notKey.data.items).toEqual([]);
  });

  it('filters by hero and by author, newest first, with paging', async () => {
    const a = await create({ title: 'First' });
    const b = await create({ title: 'Second' });
    if (!a.success || !b.success) throw new Error('setup');

    const mine = await service.listCombos({ authorId, heroId: 'maxx_the_hype_nitro' });
    expect(mine.success && mine.data.items.map((c) => c.title)).toEqual(['Second', 'First']);
    expect(mine.success && mine.data.total).toBe(2);

    const page = await service.listCombos({ authorId, limit: 1, offset: 1 });
    expect(page.success && page.data.items.map((c) => c.title)).toEqual(['First']);
    expect(page.success && page.data.total).toBe(2);

    const otherHero = await service.listCombos({ authorId, heroId: 'dash_io' });
    expect(otherHero.success && otherHero.data.items).toEqual([]);
    const someoneElse = await service.listCombos({ authorId: otherId });
    expect(someoneElse.success && someoneElse.data.items).toEqual([]);
  });

  it('searches by words in the title or in the name of a card it is filed under', async () => {
    const created = await create({ title: 'Mechanoid goes wide' });
    if (!created.success) throw new Error(created.error);
    const byTitle = await service.listCombos({ authorId, q: 'goes WIDE' });
    const byCard = await service.listCombos({ authorId, q: 'hit the gas' });
    const none = await service.listCombos({ authorId, q: 'supercell' });
    const wildcard = await service.listCombos({ authorId, q: '%' });
    expect(byTitle.success && byTitle.data.items.map((c) => c.id)).toEqual([created.data.id]);
    expect(byCard.success && byCard.data.items.map((c) => c.id)).toEqual([created.data.id]);
    expect(none.success && none.data.items).toEqual([]);
    expect(wildcard.success && wildcard.data.items).toEqual([]);
  });

  it('gives each listed combo its cards, for thumbnails', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const list = await service.listCombos({ authorId });
    expect(list.success && list.data.items[0].cards.map((c) => c.name)).toContain('Hit the Gas');
  });
});

describe('updateCombo', () => {
  it('lets the author change the title, description and captions', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const updated = await service.updateCombo(created.data.id, author(), {
      title: 'Renamed',
      description: 'New note',
      captions: ['one', 'two'],
    });
    expect(updated).toMatchObject({ success: true, data: { title: 'Renamed', description: 'New note', captions: ['one', 'two'] } });
  });

  it('keeps what the update does not mention', async () => {
    const created = await create({ description: 'Keep me', captions: ['a'] });
    if (!created.success) throw new Error(created.error);
    const updated = await service.updateCombo(created.data.id, author(), { title: 'Only the title' });
    expect(updated).toMatchObject({ success: true, data: { title: 'Only the title', description: 'Keep me', captions: ['a'] } });
  });

  it('refuses another user', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.updateCombo(created.data.id, other(), { title: 'Hijacked' });
    expect(result).toMatchObject({ success: false, code: 'forbidden' });
    const still = await service.getCombo(created.data.id);
    expect(still.success && still.data?.title).toBe('Five Mechanoid swings');
  });

  it('lets an admin edit anyone’s combo', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.updateCombo(created.data.id, admin(), { title: 'Fixed by admin' });
    expect(result).toMatchObject({ success: true, data: { title: 'Fixed by admin', authorId } });
  });

  it('refuses more captions than the turn has steps', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.updateCombo(created.data.id, author(), { captions: ['1', '2', '3', '4'] });
    expect(result).toMatchObject({ success: false, code: 'invalid' });
  });

  it('reports a combo that does not exist', async () => {
    expect(await service.updateCombo('zz-missing', admin(), { title: 'x' })).toMatchObject({ success: false, code: 'not_found' });
  });
});

describe('setComboCards', () => {
  it('replaces the card list, so the author can add a card and drop an incidental one', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.setComboCards(created.data.id, author(), [
      { cardUniqueId: cardIdByTalishar.nitro_mechanoid, isKey: true },
      { cardUniqueId: cardIdByTalishar.supercell_blue, isKey: false },
    ]);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.cards.map((c) => [c.cardUniqueId, c.isKey])).toEqual([
      [cardIdByTalishar.nitro_mechanoid, true],
      [cardIdByTalishar.supercell_blue, false],
    ]);
  });

  it('refuses a card that does not exist and changes nothing', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.setComboCards(created.data.id, author(), [{ cardUniqueId: 'zz-not-a-card', isKey: true }]);
    expect(result).toMatchObject({ success: false, code: 'invalid' });
    const still = await service.getCombo(created.data.id);
    expect(still.success && still.data?.cards).toHaveLength(LOGGED.length);
  });

  it('refuses another user', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.setComboCards(created.data.id, other(), []);
    expect(result).toMatchObject({ success: false, code: 'forbidden' });
  });
});

describe('deleteCombo', () => {
  it('refuses the author: users cannot delete combos', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    expect(await service.deleteCombo(created.data.id, author())).toMatchObject({ success: false, code: 'forbidden' });
    const still = await service.getCombo(created.data.id);
    expect(still.success && still.data?.id).toBe(created.data.id);
  });

  it('lets an admin delete, taking the card links with it', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    expect(await service.deleteCombo(created.data.id, admin())).toEqual({ success: true, data: true });
    expect(await service.getCombo(created.data.id)).toEqual({ success: true, data: null });
    const list = await service.listCombos({ cardUniqueId: cardIdByTalishar.hit_the_gas_blue, authorId });
    expect(list.success && list.data.items).toEqual([]);
  });

  it('reports a combo that does not exist', async () => {
    expect(await service.deleteCombo('zz-missing', admin())).toMatchObject({ success: false, code: 'not_found' });
  });
});

describe('when the author account is removed', () => {
  it('keeps the combo, with no author', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    await db.delete(users).where(eq(users.id, authorId));
    const found = await service.getCombo(created.data.id);
    expect(found.success && found.data).toMatchObject({ id: created.data.id, authorId: null, authorUsername: null });
  });
});

describe('lookupLoggedCards (card info for building a snapshot)', () => {
  it('returns name, pitch and types keyed by the id the game log used', async () => {
    const info = await service.lookupLoggedCards(['throttle_red', 'nitro_mechanoidc', 'zz_not_a_card_red']);
    expect(Object.keys(info).sort()).toEqual(['nitro_mechanoidc', 'throttle_red']);
    expect(info.throttle_red).toMatchObject({ name: 'Throttle', pitch: 1 });
    expect(Array.isArray(info.throttle_red.types)).toBe(true);
    expect(info.nitro_mechanoidc.name).toBe('Nitro Mechanoid');
  });

  it('returns nothing for no ids', async () => {
    expect(await service.lookupLoggedCards([])).toEqual({});
  });
});

describe('countCombosByCard (badges on card tiles)', () => {
  it('counts combos per card and leaves out cards with none', async () => {
    const ask = [cardIdByTalishar.hit_the_gas_blue, cardIdByTalishar.supercell_blue, 'zz-not-a-card'];
    const before = await service.countCombosByCard(ask);
    await create({ title: 'One' });
    await create({ title: 'Two' });
    const after = await service.countCombosByCard(ask);
    expect(after.success && before.success).toBe(true);
    if (!after.success || !before.success) return;
    const base = before.data[cardIdByTalishar.hit_the_gas_blue] ?? 0;
    expect(after.data[cardIdByTalishar.hit_the_gas_blue]).toBe(base + 2);
    expect(after.data[cardIdByTalishar.supercell_blue]).toBe(before.data[cardIdByTalishar.supercell_blue]);
    expect(after.data).not.toHaveProperty('zz-not-a-card');
  });

  it('returns nothing for no cards', async () => {
    expect(await service.countCombosByCard([])).toEqual({ success: true, data: {} });
  });
});
