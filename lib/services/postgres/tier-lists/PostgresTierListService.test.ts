/**
 * Integration tests for PostgresTierListService (real local Docker DB).
 *
 * A tier list (migration 0151) is a player's own named ranking of heroes.
 * Lists are private: every call names the owner, and someone else's list
 * reads as not found.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { db } from '@/lib/postgres/db';
import { users } from '@/lib/postgres/schema';
import { inArray } from 'drizzle-orm';
import { PostgresTierListService, MAX_TIER_LISTS_PER_USER } from './PostgresTierListService';

const service = new PostgresTierListService();
let ownerId: string; let otherId: string;

const nationals = {
  name: 'Road to Nationals 2027 A',
  tiers: [
    { label: 'Going To Win A Lot', heroes: ['Kano', 'Rhinar'] },
    { label: 'Not Going To Win Any', color: 'purple', heroes: ['ser_boltyn_breaker_of_dawn'] },
  ],
};

async function make(input: Record<string, unknown> = nationals, userId = ownerId) {
  const result = await service.createTierList(userId, input);
  if (!result.success) throw new Error(result.error);
  return result.data;
}

beforeEach(async () => {
  ownerId = crypto.randomUUID(); otherId = crypto.randomUUID();
  await db.insert(users).values([
    { id: ownerId, username: `tier-owner-${ownerId}` },
    { id: otherId, username: `tier-other-${otherId}` },
  ]);
});

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, [ownerId, otherId]));
});

describe('createTierList', () => {
  it('saves the name, format and tiers with hero names turned into ids', async () => {
    const list = await make();
    expect(list).toMatchObject({
      name: 'Road to Nationals 2027 A',
      format: 'cc',
      tiers: [
        { label: 'Going To Win A Lot', color: 'red', heroes: ['kano_dracai_of_aether', 'rhinar_reckless_rampage'] },
        { label: 'Not Going To Win Any', color: 'purple', heroes: ['ser_boltyn_breaker_of_dawn'] },
      ],
    });
    expect(list.id).toBeTruthy();
  });

  it('refuses a list with a hero it cannot place, naming the hero, and saves nothing', async () => {
    const result = await service.createTierList(ownerId, { name: 'x', tiers: [{ label: 'Top', heroes: ['Gandalf'] }] });
    expect(result).toMatchObject({ success: false, code: 'invalid' });
    expect(!result.success && result.error).toContain('Gandalf');
    const mine = await service.listTierLists(ownerId);
    expect(mine.success && mine.data).toEqual([]);
  });

  it('stops at the most lists one player can keep', async () => {
    for (let i = 0; i < MAX_TIER_LISTS_PER_USER; i++) await make({ name: `list ${i}` });
    const result = await service.createTierList(ownerId, { name: 'one too many' });
    expect(result).toMatchObject({ success: false, code: 'limit' });
  });
});

describe('listTierLists', () => {
  it("returns only the player's own lists, oldest first", async () => {
    const first = await make({ name: 'first' });
    const second = await make({ name: 'second' });
    await make({ name: 'not mine' }, otherId);
    const result = await service.listTierLists(ownerId);
    expect(result.success && result.data.map((l) => l.id)).toEqual([first.id, second.id]);
  });
});

describe('getTierList', () => {
  it('returns my list, and not found for someone else\'s', async () => {
    const list = await make();
    expect(await service.getTierList(ownerId, list.id)).toMatchObject({ success: true, data: { id: list.id } });
    expect(await service.getTierList(otherId, list.id)).toMatchObject({ success: false, code: 'not_found' });
  });
});

describe('updateTierList', () => {
  it('renames without touching the tiers', async () => {
    const list = await make();
    const result = await service.updateTierList(ownerId, list.id, { name: 'Tier list B' });
    expect(result).toMatchObject({ success: true, data: { name: 'Tier list B', tiers: list.tiers } });
  });

  it('replaces the tiers, keeping the name', async () => {
    const list = await make();
    const result = await service.updateTierList(ownerId, list.id, { tiers: [{ label: 'Only', heroes: ['Rhinar'] }] });
    expect(result).toMatchObject({
      success: true,
      data: { name: list.name, tiers: [{ label: 'Only', color: 'red', heroes: ['rhinar_reckless_rampage'] }] },
    });
  });

  it('refuses a bad change and leaves the list as it was', async () => {
    const list = await make();
    const result = await service.updateTierList(ownerId, list.id, { tiers: [{ label: 'Top', heroes: ['Gandalf'] }] });
    expect(result).toMatchObject({ success: false, code: 'invalid' });
    expect(await service.getTierList(ownerId, list.id)).toMatchObject({ success: true, data: { tiers: list.tiers } });
  });

  it("cannot change someone else's list", async () => {
    const list = await make();
    expect(await service.updateTierList(otherId, list.id, { name: 'mine now' })).toMatchObject({ success: false, code: 'not_found' });
  });
});

describe('deleteTierList', () => {
  it('deletes my list', async () => {
    const list = await make();
    expect(await service.deleteTierList(ownerId, list.id)).toMatchObject({ success: true });
    expect(await service.getTierList(ownerId, list.id)).toMatchObject({ success: false, code: 'not_found' });
  });

  it("cannot delete someone else's list", async () => {
    const list = await make();
    expect(await service.deleteTierList(otherId, list.id)).toMatchObject({ success: false, code: 'not_found' });
    expect(await service.getTierList(ownerId, list.id)).toMatchObject({ success: true });
  });
});
