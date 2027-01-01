/**
 * Integration tests for PostgresSynergyService (real local Docker DB).
 *
 * A synergy (migration 0150) is "this card works with those": a key card and
 * rated ingredients, each a single card or a card group. The running example
 * is Pulsewave Harpoon: cheap boost attacks before it (a group), and Twin
 * Drive (a card).
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { db } from '@/lib/postgres/db';
import { cardGroups, cards, combos, synergies, users } from '@/lib/postgres/schema';
import { inArray } from 'drizzle-orm';
import { PostgresCardGroupService } from '../card-groups/PostgresCardGroupService';
import { PostgresComboService } from '../combo/PostgresComboService';
import { PostgresSynergyService } from './PostgresSynergyService';

let ids: Record<string, string> = {};
let authorId: string; let otherId: string; let adminId: string;
let groupMembers: string[] = [];
const groups = new PostgresCardGroupService(async () => groupMembers);
const service = new PostgresSynergyService(groups);
const comboService = new PostgresComboService();

const author = () => ({ userId: authorId, isSuperAdmin: false });
const other = () => ({ userId: otherId, isSuperAdmin: false });
const admin = () => ({ userId: adminId, isSuperAdmin: true });

async function makeGroup(name = 'zz cheap boost attacks') {
  const result = await groups.createGroup({ authorId, name, query: 'keywords=boost&type=attack' });
  if (!result.success) throw new Error(result.error);
  return result.data;
}

async function makeHarpoon(overrides: Record<string, unknown> = {}) {
  const group = await makeGroup();
  const result = await service.createSynergy({
    authorId,
    keyCardUniqueId: ids.pulsewave_harpoon_red,
    title: 'Harpoon off a stack of boosts',
    reason: 'Each boost before it raises X.',
    requirement: '3 boosts before it is fairly reliable; 2 is not; 1 is definitely not.',
    ingredients: [
      { groupId: group.id, rating: 'great', reason: 'A boost that still applies pressure' },
      { cardUniqueId: ids.twin_drive_red, rating: 'great', reason: 'Two boosts in one card' },
    ],
    ...overrides,
  });
  return { group, result };
}

beforeAll(async () => {
  const rows = await db
    .select({ id: cards.cardUniqueId, talishar: cards.talisharCardId })
    .from(cards)
    .where(inArray(cards.talisharCardId, ['zipper_hit_red', 'metex_red', 'zero_to_sixty_red', 'pulsewave_harpoon_red', 'twin_drive_red', 'supercell_blue']));
  ids = Object.fromEntries(rows.map((r) => [r.talishar!, r.id]));
  expect(Object.keys(ids)).toHaveLength(6);
});

beforeEach(async () => {
  authorId = crypto.randomUUID(); otherId = crypto.randomUUID(); adminId = crypto.randomUUID();
  await db.insert(users).values([
    { id: authorId, username: `syn-author-${authorId}` },
    { id: otherId, username: `syn-other-${otherId}` },
    { id: adminId, username: `syn-admin-${adminId}`, isSuperAdmin: true },
  ]);
  groupMembers = [ids.zipper_hit_red, ids.metex_red, ids.zero_to_sixty_red];
});

afterEach(async () => {
  const mine = [authorId, otherId, adminId];
  await db.delete(combos).where(inArray(combos.authorId, mine));
  await db.delete(synergies).where(inArray(synergies.authorId, mine));
  await db.delete(cardGroups).where(inArray(cardGroups.authorId, mine));
  await db.delete(users).where(inArray(users.id, mine));
});

describe('createSynergy', () => {
  it('saves the key card, why it works, what it needs, and its rated ingredients in order', async () => {
    const { group, result } = await makeHarpoon();
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toMatchObject({
      title: 'Harpoon off a stack of boosts',
      reason: 'Each boost before it raises X.',
      authorId,
      keyCard: { cardUniqueId: ids.pulsewave_harpoon_red, name: 'Pulsewave Harpoon' },
    });
    expect(result.data.requirement).toMatch(/3 boosts/);
    expect(result.data.ingredients).toHaveLength(2);
    expect(result.data.ingredients[0]).toMatchObject({
      kind: 'group', rating: 'great', reason: 'A boost that still applies pressure',
      group: { id: group.id, name: 'zz cheap boost attacks', total: 3 },
    });
    expect(result.data.ingredients[0].group!.members.map((m) => m.name)).toContain('Zipper Hit');
    expect(result.data.ingredients[1]).toMatchObject({
      kind: 'card', rating: 'great', reason: 'Two boosts in one card',
      card: { cardUniqueId: ids.twin_drive_red, name: 'Twin Drive' },
    });
  });

  it('can be saved with no ingredients yet', async () => {
    const { result } = await makeHarpoon({ ingredients: [] });
    expect(result.success && result.data.ingredients).toEqual([]);
  });

  it.each([
    ['no title', { title: ' ' }],
    ['a key card that does not exist', { keyCardUniqueId: 'zz-not-a-card' }],
    ['an ingredient that is both a card and a group', { ingredients: [{ cardUniqueId: 'a', groupId: 'b', rating: 'great' }] }],
    ['an ingredient that is neither', { ingredients: [{ rating: 'great' }] }],
    ['a rating it does not know', { ingredients: [{ cardUniqueId: 'x', rating: 'amazing' }] }],
    ['an ingredient card that does not exist', { ingredients: [{ cardUniqueId: 'zz-not-a-card', rating: 'fine' }] }],
    ['an ingredient group that does not exist', { ingredients: [{ groupId: 'zz-not-a-group', rating: 'fine' }] }],
  ])('refuses %s', async (_label, overrides) => {
    const { result } = await makeHarpoon(overrides);
    expect(result).toMatchObject({ success: false, code: 'invalid' });
  });

  it('refuses the key card as its own ingredient', async () => {
    const { result } = await makeHarpoon({ ingredients: [{ cardUniqueId: ids.pulsewave_harpoon_red, rating: 'great' }] });
    expect(result).toMatchObject({ success: false, code: 'invalid' });
  });
});

describe('listForCard (what a card panel shows)', () => {
  it('lists a synergy under its key card', async () => {
    const { result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    const found = await service.listForCard(ids.pulsewave_harpoon_red);
    expect(found.success && found.data.asKey.map((s) => s.id)).toContain(result.data.id);
  });

  it('lists it under a card named directly as an ingredient, with its rating', async () => {
    const { result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    const found = await service.listForCard(ids.twin_drive_red);
    const entry = found.success ? found.data.asIngredient.find((e) => e.synergy.id === result.data.id) : undefined;
    expect(entry).toMatchObject({ rating: 'great', reason: 'Two boosts in one card', viaGroup: null });
    expect(entry!.synergy.keyCard?.name).toBe('Pulsewave Harpoon');
  });

  it('lists it under every card of an ingredient group, saying which group', async () => {
    const { group, result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    const found = await service.listForCard(ids.metex_red);
    const entry = found.success ? found.data.asIngredient.find((e) => e.synergy.id === result.data.id) : undefined;
    expect(entry).toMatchObject({ rating: 'great', viaGroup: { id: group.id, name: 'zz cheap boost attacks' } });
  });

  it('uses the card’s own rating in the group when it has one', async () => {
    const { group, result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    await groups.setCardOverride(group.id, author(), ids.metex_red, { rating: 'playable', note: 'Playable, not great.' });
    const found = await service.listForCard(ids.metex_red);
    const entry = found.success ? found.data.asIngredient.find((e) => e.synergy.id === result.data.id) : undefined;
    expect(entry).toMatchObject({ rating: 'playable', cardNote: 'Playable, not great.' });
  });

  it('does not list it under a card removed from the group by hand', async () => {
    const { group, result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    await groups.setCardOverride(group.id, author(), ids.metex_red, { excluded: true });
    const found = await service.listForCard(ids.metex_red);
    expect(found.success && found.data.asIngredient.some((e) => e.synergy.id === result.data.id)).toBe(false);
  });

  it('is empty for a card in no synergy', async () => {
    await makeHarpoon();
    const found = await service.listForCard(ids.supercell_blue);
    expect(found.success && found.data.asKey.filter((s) => s.authorId === authorId)).toEqual([]);
    expect(found.success && found.data.asIngredient.filter((e) => e.synergy.authorId === authorId)).toEqual([]);
  });
});

describe('updateSynergy', () => {
  it('lets the author change the text and replace the ingredients', async () => {
    const { result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    const updated = await service.updateSynergy(result.data.id, author(), {
      title: 'Harpoon', requirement: '',
      ingredients: [{ cardUniqueId: ids.twin_drive_red, rating: 'fine' }],
    });
    expect(updated).toMatchObject({ success: true, data: { title: 'Harpoon', requirement: null, reason: 'Each boost before it raises X.' } });
    expect(updated.success && updated.data.ingredients.map((i) => [i.kind, i.rating])).toEqual([['card', 'fine']]);
  });

  it('keeps the ingredients when the update does not mention them', async () => {
    const { result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    const updated = await service.updateSynergy(result.data.id, author(), { title: 'Renamed' });
    expect(updated.success && updated.data.ingredients).toHaveLength(2);
  });

  it('refuses another user, lets an admin through, and reports a missing synergy', async () => {
    const { result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    expect(await service.updateSynergy(result.data.id, other(), { title: 'x' })).toMatchObject({ success: false, code: 'forbidden' });
    expect(await service.updateSynergy(result.data.id, admin(), { title: 'Fixed' })).toMatchObject({ success: true, data: { title: 'Fixed' } });
    expect(await service.updateSynergy('zz-missing', admin(), { title: 'x' })).toMatchObject({ success: false, code: 'not_found' });
  });
});

describe('deleteSynergy', () => {
  it('refuses the author and lets an admin delete', async () => {
    const { result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    expect(await service.deleteSynergy(result.data.id, author())).toMatchObject({ success: false, code: 'forbidden' });
    expect(await service.deleteSynergy(result.data.id, admin())).toEqual({ success: true, data: true });
    expect(await service.getSynergy(result.data.id)).toEqual({ success: true, data: null });
  });
});

describe('example turns (a recorded combo attached to a synergy)', () => {
  const snapshot = {
    turn: 3, result: 'win', lethal: false,
    hero: { cardId: 'maxx_the_hype_nitro', name: 'Maxx', imageUrl: null },
    opponent: { cardId: 'arakni_huntsman', name: 'Arakni', imageUrl: null },
    opponentLife: { start: 30, end: 20 }, damage: { dealt: 10, threatened: 14 },
    steps: [{ cardId: 'pulsewave_harpoon_red', name: 'Pulsewave Harpoon', imageUrl: null, kind: 'attack', pitched: [] }],
    takenAt: '2026-12-01', deckName: 'Crankiest Maxx',
  };

  it('shows a combo as an example of the synergy it is attached to', async () => {
    const { result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    const combo = await comboService.createCombo({ authorId, title: 'Three boosts into Harpoon', snapshot: snapshot as any });
    if (!combo.success) throw new Error(combo.error);

    const attached = await service.setComboSynergy(combo.data.id, result.data.id, author());
    expect(attached.success).toBe(true);
    const withExample = await service.getSynergy(result.data.id);
    expect(withExample.success && withExample.data?.examples).toEqual([{ id: combo.data.id, title: 'Three boosts into Harpoon' }]);

    await service.setComboSynergy(combo.data.id, null, author());
    const without = await service.getSynergy(result.data.id);
    expect(without.success && without.data?.examples).toEqual([]);
  });

  it('only lets the combo’s author or an admin attach it', async () => {
    const { result } = await makeHarpoon();
    if (!result.success) throw new Error(result.error);
    const combo = await comboService.createCombo({ authorId, title: 'T', snapshot: snapshot as any });
    if (!combo.success) throw new Error(combo.error);
    expect(await service.setComboSynergy(combo.data.id, result.data.id, other())).toMatchObject({ success: false, code: 'forbidden' });
    expect(await service.setComboSynergy(combo.data.id, 'zz-missing', author())).toMatchObject({ success: false, code: 'not_found' });
    expect(await service.setComboSynergy('zz-missing', result.data.id, author())).toMatchObject({ success: false, code: 'not_found' });
  });
});

describe('a synergy about a whole group ("any Hyper Driver works with Supercell")', () => {
  async function makeGroupKeyed(overrides: Record<string, unknown> = {}) {
    const group = await makeGroup('zz any boost lead-in');
    const result = await service.createSynergy({
      authorId,
      keyGroupId: group.id,
      title: 'Lead-ins feed the big payoff',
      ingredients: [{ cardUniqueId: ids.pulsewave_harpoon_red, rating: 'great' }],
      ...overrides,
    });
    return { group, result };
  }

  it('takes a card group as its key instead of one card', async () => {
    const { group, result } = await makeGroupKeyed();
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.keyCard).toBeNull();
    expect(result.data.keyGroup).toMatchObject({ id: group.id, name: 'zz any boost lead-in', total: 3 });
    expect(result.data.keyGroup!.members.map((m) => m.name)).toContain('Zipper Hit');
  });

  it('is listed as "its own" under every card of that group', async () => {
    const { result } = await makeGroupKeyed();
    if (!result.success) throw new Error(result.error);
    const found = await service.listForCard(ids.metex_red);
    expect(found.success && found.data.asKey.map((s) => s.id)).toContain(result.data.id);
    expect(found.success && found.data.asIngredient.some((e) => e.synergy.id === result.data.id)).toBe(false);
  });

  it('is not listed under a card removed from the key group by hand', async () => {
    const { group, result } = await makeGroupKeyed();
    if (!result.success) throw new Error(result.error);
    await groups.setCardOverride(group.id, author(), ids.metex_red, { excluded: true });
    const found = await service.listForCard(ids.metex_red);
    expect(found.success && found.data.asKey.some((s) => s.id === result.data.id)).toBe(false);
  });

  it('is listed under its ingredient card, naming the group it works with', async () => {
    const { result } = await makeGroupKeyed();
    if (!result.success) throw new Error(result.error);
    const found = await service.listForCard(ids.pulsewave_harpoon_red);
    const entry = found.success ? found.data.asIngredient.find((e) => e.synergy.id === result.data.id) : undefined;
    expect(entry?.synergy.keyGroup?.name).toBe('zz any boost lead-in');
  });

  it.each([
    ['both a key card and a key group', (g: string) => ({ keyCardUniqueId: ids.twin_drive_red, keyGroupId: g })],
    ['neither', () => ({ keyGroupId: undefined })],
    ['a key group that does not exist', () => ({ keyGroupId: 'zz-not-a-group' })],
    ['the key group as its own ingredient', (g: string) => ({ ingredients: [{ groupId: g, rating: 'fine' }] })],
  ])('refuses %s', async (_label, build) => {
    const group = await makeGroup('zz another group');
    const result = await service.createSynergy({
      authorId, keyGroupId: group.id, title: 'T', ingredients: [], ...(build(group.id) as Record<string, unknown>),
    });
    expect(result).toMatchObject({ success: false, code: 'invalid' });
  });
});
