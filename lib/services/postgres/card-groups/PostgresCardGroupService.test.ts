/**
 * Integration tests for PostgresCardGroupService (real local Docker DB).
 *
 * A card group (migration 0149) is a named /tags search; its members are the
 * cards that search matches. Most tests hand the service a fixed member list
 * so they do not depend on card data; "the real search" block runs the actual
 * card search for the example that started this (cheap boost attacks).
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { db } from '@/lib/postgres/db';
import { cardGroups, cards, users } from '@/lib/postgres/schema';
import { eq, inArray } from 'drizzle-orm';
import { PostgresCardGroupService } from './PostgresCardGroupService';

let ids: Record<string, string> = {};
let authorId: string;
let otherId: string;
let adminId: string;
const createdIds: string[] = [];

let nextMembers: string[] = [];
const service = new PostgresCardGroupService(async () => nextMembers);

const author = () => ({ userId: authorId, isSuperAdmin: false });
const other = () => ({ userId: otherId, isSuperAdmin: false });
const admin = () => ({ userId: adminId, isSuperAdmin: true });

async function create(svc: PostgresCardGroupService = service, overrides: Record<string, unknown> = {}) {
  const result = await svc.createGroup({
    authorId,
    name: `zz group ${crypto.randomUUID().slice(0, 8)}`,
    query: 'keywords=boost&type=attack',
    ...overrides,
  });
  if (result.success) createdIds.push(result.data.id);
  return result;
}

beforeAll(async () => {
  const rows = await db
    .select({ id: cards.cardUniqueId, talishar: cards.talisharCardId })
    .from(cards)
    .where(inArray(cards.talisharCardId, ['zipper_hit_red', 'metex_red', 'zero_to_sixty_red', 'zipper_hit_yellow', 'pulsewave_harpoon_red', 'twin_drive_red']));
  ids = Object.fromEntries(rows.map((r) => [r.talishar!, r.id]));
  expect(Object.keys(ids).sort()).toEqual(['metex_red', 'pulsewave_harpoon_red', 'twin_drive_red', 'zero_to_sixty_red', 'zipper_hit_red', 'zipper_hit_yellow']);
});

beforeEach(async () => {
  authorId = crypto.randomUUID(); otherId = crypto.randomUUID(); adminId = crypto.randomUUID();
  await db.insert(users).values([
    { id: authorId, username: `group-author-${authorId}` },
    { id: otherId, username: `group-other-${otherId}` },
    { id: adminId, username: `group-admin-${adminId}`, isSuperAdmin: true },
  ]);
  nextMembers = [ids.zipper_hit_red, ids.metex_red, ids.zero_to_sixty_red];
});

afterEach(async () => {
  // By author, not by tracked id: a create that failed half-way must not leave a group behind.
  await db.delete(cardGroups).where(inArray(cardGroups.authorId, [authorId, otherId, adminId]));
  createdIds.length = 0;
  await db.delete(users).where(inArray(users.id, [authorId, otherId, adminId]));
});

describe('createGroup', () => {
  it('saves the name, the filters in canonical form, and the cards they match', async () => {
    const result = await create(service, { name: ' Cheap boost attacks ', description: 'They set up Harpoon.', query: '?type=attack&keywords=boost&sortBy=name' });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toMatchObject({
      name: 'Cheap boost attacks',
      description: 'They set up Harpoon.',
      query: 'keywords=boost&type=attack',
      authorId,
      total: 3,
    });
    expect(result.data.members.map((m) => m.cardUniqueId)).toEqual([ids.zipper_hit_red, ids.metex_red, ids.zero_to_sixty_red]);
    expect(result.data.members[0]).toMatchObject({ name: 'Zipper Hit', pitch: 1 });
  });

  it('refuses a group with no name', async () => {
    expect(await create(service, { name: ' ' })).toMatchObject({ success: false, code: 'invalid' });
  });

  it('refuses a search with no filters', async () => {
    expect(await create(service, { query: 'sortBy=name&view=images' })).toMatchObject({ success: false, code: 'invalid' });
  });

  it('refuses a search that matches no cards', async () => {
    nextMembers = [];
    expect(await create()).toMatchObject({ success: false, code: 'invalid' });
  });

  it('refuses a search too wide to be a group of similar cards', async () => {
    nextMembers = Array.from({ length: 301 }, (_, i) => `card-${i}`);
    expect(await create()).toMatchObject({ success: false, code: 'invalid' });
  });
});

describe('listGroupsForCard (the "similar cards" of a card)', () => {
  it('returns the groups a card is in, with their other cards', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.listGroupsForCard(ids.zipper_hit_red);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const mine = result.data.find((g) => g.id === created.data.id);
    expect(mine).toBeDefined();
    expect(mine!.total).toBe(3);
    expect(mine!.members.map((m) => m.name)).toEqual(expect.arrayContaining(['MetEx', 'Zero to Sixty', 'Zipper Hit']));
  });

  it('leaves out groups the card is not in', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.listGroupsForCard(ids.zipper_hit_yellow);
    expect(result.success && result.data.some((g) => g.id === created.data.id)).toBe(false);
  });

  it('caps the members it returns per group but reports the full count', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.listGroupsForCard(ids.zipper_hit_red, { memberLimit: 2 });
    const mine = result.success ? result.data.find((g) => g.id === created.data.id) : undefined;
    expect(mine?.members).toHaveLength(2);
    expect(mine?.total).toBe(3);
  });
});

describe('getGroup and refreshing', () => {
  it('returns null for a group that does not exist', async () => {
    expect(await service.getGroup('zz-missing')).toEqual({ success: true, data: null });
  });

  it('re-runs the search when the stored members have gone stale, picking up new matches', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    nextMembers = [...nextMembers, ids.twin_drive_red];

    const fresh = await service.getGroup(created.data.id);
    expect(fresh.success && fresh.data?.total).toBe(3); // refreshed moments ago: not re-run

    await db.update(cardGroups).set({ membersRefreshedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) }).where(eq(cardGroups.id, created.data.id));
    const stale = await service.getGroup(created.data.id);
    expect(stale.success && stale.data?.total).toBe(4);
    expect(stale.success && stale.data?.members.map((m) => m.cardUniqueId)).toContain(ids.twin_drive_red);
  });

  it('keeps the old members when a re-run fails or comes back empty', async () => {
    const failing = new PostgresCardGroupService(async () => { throw new Error('search down'); });
    const created = await create();
    if (!created.success) throw new Error(created.error);
    await db.update(cardGroups).set({ membersRefreshedAt: new Date(0) }).where(eq(cardGroups.id, created.data.id));
    const result = await failing.getGroup(created.data.id);
    expect(result.success && result.data?.total).toBe(3);
  });
});

describe('updateGroup', () => {
  it('lets the author rename it and change the filters, re-running the search', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    nextMembers = [ids.zipper_hit_red, ids.metex_red];
    const result = await service.updateGroup(created.data.id, author(), { name: 'Red cost 1', query: 'keywords=boost&pitch=1&costMin=1' });
    expect(result).toMatchObject({ success: true, data: { name: 'Red cost 1', query: 'costMin=1&keywords=boost&pitch=1', total: 2 } });
  });

  it('does not re-run the search for a rename alone', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    nextMembers = [];
    const result = await service.updateGroup(created.data.id, author(), { name: 'Renamed' });
    expect(result).toMatchObject({ success: true, data: { name: 'Renamed', total: 3 } });
  });

  it('refuses another user, and lets an admin through', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    expect(await service.updateGroup(created.data.id, other(), { name: 'Hijack' })).toMatchObject({ success: false, code: 'forbidden' });
    expect(await service.updateGroup(created.data.id, admin(), { name: 'Fixed' })).toMatchObject({ success: true, data: { name: 'Fixed' } });
  });

  it('reports a group that does not exist', async () => {
    expect(await service.updateGroup('zz-missing', admin(), { name: 'x' })).toMatchObject({ success: false, code: 'not_found' });
  });
});

describe('deleteGroup', () => {
  it('refuses the author and lets an admin delete', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    expect(await service.deleteGroup(created.data.id, author())).toMatchObject({ success: false, code: 'forbidden' });
    expect(await service.deleteGroup(created.data.id, admin())).toEqual({ success: true, data: true });
    expect(await service.getGroup(created.data.id)).toEqual({ success: true, data: null });
  });
});

describe('the real search', () => {
  const real = new PostgresCardGroupService();

  it('finds the cheap pressure boost attacks: boost, attack, cost 1 or less, 4+ power', async () => {
    const result = await create(real, { name: 'zz cheap pressure boost attacks', query: 'keywords=boost&type=attack&costMax=1&powerMin=4' });
    expect(result.success).toBe(true);
    if (!result.success) return;
    const members = new Set(result.data.members.map((m) => m.cardUniqueId));
    expect(members.has(ids.zipper_hit_red)).toBe(true);
    expect(members.has(ids.metex_red)).toBe(true);
    expect(members.has(ids.zero_to_sixty_red)).toBe(true);
    // Yellow Zipper Hit costs 1 and hits for 4, so it belongs; Twin Drive costs 2, so it does not.
    expect(members.has(ids.zipper_hit_yellow)).toBe(true);
    expect(members.has(ids.twin_drive_red)).toBe(false);
    expect(result.data.total).toBe(result.data.members.length);
  });
});

describe('hand edits to a group (a search cannot say "not worth playing")', () => {
  it('leaves a removed card out of the group, its count and its own similar cards', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.setCardOverride(created.data.id, author(), ids.metex_red, { excluded: true });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.total).toBe(2);
    expect(result.data.members.map((m) => m.cardUniqueId)).not.toContain(ids.metex_red);
    expect(result.data.excludedCards.map((c) => c.cardUniqueId)).toEqual([ids.metex_red]);

    const forRemoved = await service.listGroupsForCard(ids.metex_red);
    expect(forRemoved.success && forRemoved.data.some((g) => g.id === created.data.id)).toBe(false);
    const forKept = await service.listGroupsForCard(ids.zipper_hit_red);
    expect(forKept.success && forKept.data.find((g) => g.id === created.data.id)?.total).toBe(2);
  });

  it('keeps a card removed when the search is re-run', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    await service.setCardOverride(created.data.id, author(), ids.metex_red, { excluded: true });
    await db.update(cardGroups).set({ membersRefreshedAt: new Date(0) }).where(eq(cardGroups.id, created.data.id));
    const again = await service.getGroup(created.data.id);
    expect(again.success && again.data?.members.map((m) => m.cardUniqueId)).not.toContain(ids.metex_red);
  });

  it('puts a card back', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    await service.setCardOverride(created.data.id, author(), ids.metex_red, { excluded: true });
    const back = await service.setCardOverride(created.data.id, author(), ids.metex_red, { excluded: false });
    expect(back.success && back.data.total).toBe(3);
    expect(back.success && back.data.excludedCards).toEqual([]);
  });

  it('rates one card inside the group and keeps a note on it', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    const result = await service.setCardOverride(created.data.id, author(), ids.zero_to_sixty_red, { rating: 'playable', note: 'Playable, not great.' });
    const card = result.success ? result.data.members.find((m) => m.cardUniqueId === ids.zero_to_sixty_red) : undefined;
    expect(card).toMatchObject({ rating: 'playable', note: 'Playable, not great.' });
    const unrated = result.success ? result.data.members.find((m) => m.cardUniqueId === ids.zipper_hit_red) : undefined;
    expect(unrated).toMatchObject({ rating: null, note: null });
  });

  it('refuses a rating it does not know, and a card the group does not contain', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    expect(await service.setCardOverride(created.data.id, author(), ids.metex_red, { rating: 'amazing' as any })).toMatchObject({ success: false, code: 'invalid' });
    expect(await service.setCardOverride(created.data.id, author(), ids.twin_drive_red, { excluded: true })).toMatchObject({ success: false, code: 'invalid' });
  });

  it('refuses another user, and lets an admin through', async () => {
    const created = await create();
    if (!created.success) throw new Error(created.error);
    expect(await service.setCardOverride(created.data.id, other(), ids.metex_red, { excluded: true })).toMatchObject({ success: false, code: 'forbidden' });
    expect((await service.setCardOverride(created.data.id, admin(), ids.metex_red, { excluded: true })).success).toBe(true);
  });
});
