/**
 * Integration tests: wants LIST operations on PostgresWantsService —
 * list, create, rename/update, delete, and moving items between lists.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, wantsItems, wantsLists, printings } from '@/lib/postgres/schema';
import { PostgresWantsService } from './PostgresWantsService';

const service = new PostgresWantsService();

let me: string;
let someoneElse: string;
let p1: string;
let p2: string;

const ok = <T>(r: { success: true; data: T } | { success: false; error: string }): T => {
  if (!r.success) throw new Error(r.error);
  return r.data;
};

const itemsIn = async (listId: string) =>
  db
    .select({ printingId: wantsItems.printingId, quantity: wantsItems.quantity, priority: wantsItems.priority })
    .from(wantsItems)
    .where(eq(wantsItems.wantsListId, listId))
    .orderBy(asc(wantsItems.printingId));

const want = (userId: string, printingId: string, extra: Record<string, unknown> = {}) =>
  db.insert(wantsItems).values({ id: crypto.randomUUID(), userId, printingId, quantity: 1, ...extra } as any);

beforeAll(async () => {
  const rows = await db.select({ id: printings.printingId }).from(printings).orderBy(asc(printings.printingId)).limit(2);
  if (rows.length < 2) throw new Error('Need ≥2 printings in DB');
  [p1, p2] = rows.map((r) => r.id);
});

beforeEach(async () => {
  me = crypto.randomUUID();
  someoneElse = crypto.randomUUID();
  await db.insert(users).values([
    { id: me, username: `test-${me}` },
    { id: someoneElse, username: `test-${someoneElse}` },
  ]);
});

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, [me, someoneElse]));
});

describe('listWantsLists', () => {
  it('gives a brand-new user their Main list', async () => {
    const lists = ok(await service.listWantsLists(me));
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ name: 'Main', slug: 'main', isDefault: true, itemCount: 0, totalQuantity: 0 });
  });

  it('lists Main first, then the others by name, with card counts', async () => {
    await want(me, p1, { quantity: 2 });
    await want(me, p2, { quantity: 3 });
    const zebra = ok(await service.createWantsList(me, { name: 'Zebra' }));
    ok(await service.createWantsList(me, { name: 'Alpha' }));
    await want(me, p1, { quantity: 4, wantsListId: zebra.id });

    const lists = ok(await service.listWantsLists(me));

    expect(lists.map((l) => l.name)).toEqual(['Main', 'Alpha', 'Zebra']);
    expect(lists[0]).toMatchObject({ itemCount: 2, totalQuantity: 5 });
    expect(lists[2]).toMatchObject({ itemCount: 1, totalQuantity: 4 });
  });

  it('leaves out archived lists unless asked', async () => {
    const old = ok(await service.createWantsList(me, { name: 'Old' }));
    ok(await service.updateWantsList(old.id, me, { archived: true }));

    expect(ok(await service.listWantsLists(me)).map((l) => l.name)).toEqual(['Main']);
    expect(ok(await service.listWantsLists(me, { includeArchived: true })).map((l) => l.name)).toEqual(['Main', 'Old']);
  });

  it('never shows another user\'s lists', async () => {
    ok(await service.createWantsList(someoneElse, { name: 'Theirs' }));
    expect(ok(await service.listWantsLists(me)).map((l) => l.name)).toEqual(['Main']);
  });
});

describe('createWantsList', () => {
  it('creates a non-default list with a slug made from the name', async () => {
    const list = ok(await service.createWantsList(me, { name: '  Kano Deck  ', description: 'for nationals' }));
    expect(list).toMatchObject({
      name: 'Kano Deck', slug: 'kano-deck', description: 'for nationals', isDefault: false, userId: me,
    });
  });

  it('gives a second list with the same name a different slug', async () => {
    const a = ok(await service.createWantsList(me, { name: 'Cube' }));
    const b = ok(await service.createWantsList(me, { name: 'Cube' }));
    expect(a.slug).toBe('cube');
    expect(b.slug).not.toBe('cube');
    expect(b.slug.startsWith('cube')).toBe(true);
  });

  it('refuses an empty name', async () => {
    const r = await service.createWantsList(me, { name: '   ' });
    expect(r.success).toBe(false);
  });

  it('makes sure the Main list exists alongside the new one', async () => {
    ok(await service.createWantsList(me, { name: 'Cube' }));
    const rows = await db.select().from(wantsLists).where(eq(wantsLists.userId, me));
    expect(rows.filter((l) => l.isDefault)).toHaveLength(1);
  });
});

describe('updateWantsList', () => {
  it('renames a list and keeps its slug, so shared links keep working', async () => {
    const list = ok(await service.createWantsList(me, { name: 'Cube' }));
    const updated = ok(await service.updateWantsList(list.id, me, { name: 'Vintage Cube', pinnedInNav: true }));
    expect(updated).toMatchObject({ name: 'Vintage Cube', slug: 'cube', pinnedInNav: true });
  });

  it('refuses to change someone else\'s list', async () => {
    const theirs = ok(await service.createWantsList(someoneElse, { name: 'Theirs' }));
    const r = await service.updateWantsList(theirs.id, me, { name: 'Mine now' });
    expect(r.success).toBe(false);
  });

  it('refuses to archive the Main list', async () => {
    const [main] = ok(await service.listWantsLists(me));
    const r = await service.updateWantsList(main.id, me, { archived: true });
    expect(r.success).toBe(false);
  });
});

describe('deleteWantsList', () => {
  it('deletes the list and its cards', async () => {
    const list = ok(await service.createWantsList(me, { name: 'Cube' }));
    await want(me, p1, { wantsListId: list.id });

    ok(await service.deleteWantsList(list.id, me));

    expect(await db.select().from(wantsLists).where(eq(wantsLists.id, list.id))).toHaveLength(0);
    expect(await itemsIn(list.id)).toHaveLength(0);
  });

  it('refuses to delete the Main list', async () => {
    const [main] = ok(await service.listWantsLists(me));
    const r = await service.deleteWantsList(main.id, me);
    expect(r.success).toBe(false);
    expect(await db.select().from(wantsLists).where(eq(wantsLists.id, main.id))).toHaveLength(1);
  });

  it('refuses to delete someone else\'s list', async () => {
    const theirs = ok(await service.createWantsList(someoneElse, { name: 'Theirs' }));
    const r = await service.deleteWantsList(theirs.id, me);
    expect(r.success).toBe(false);
    expect(await db.select().from(wantsLists).where(eq(wantsLists.id, theirs.id))).toHaveLength(1);
  });
});

describe('moveWantsItems', () => {
  it('moves the chosen cards to the other list', async () => {
    await want(me, p1, { quantity: 2 });
    await want(me, p2, { quantity: 1 });
    const [main] = ok(await service.listWantsLists(me));
    const cube = ok(await service.createWantsList(me, { name: 'Cube' }));

    const result = ok(await service.moveWantsItems(me, main.id, cube.id, [p1]));

    expect(result.moved).toBe(1);
    expect(await itemsIn(main.id)).toEqual([{ printingId: p2, quantity: 1, priority: 'medium' }]);
    expect(await itemsIn(cube.id)).toEqual([{ printingId: p1, quantity: 2, priority: 'medium' }]);
  });

  it('adds to the card already on the target list, keeping the higher priority', async () => {
    await want(me, p1, { quantity: 2, priority: 'high' });
    const [main] = ok(await service.listWantsLists(me));
    const cube = ok(await service.createWantsList(me, { name: 'Cube' }));
    await want(me, p1, { quantity: 3, priority: 'low', wantsListId: cube.id });

    ok(await service.moveWantsItems(me, main.id, cube.id, [p1]));

    expect(await itemsIn(main.id)).toEqual([]);
    expect(await itemsIn(cube.id)).toEqual([{ printingId: p1, quantity: 5, priority: 'high' }]);
  });

  it('refuses to move into someone else\'s list', async () => {
    await want(me, p1);
    const [main] = ok(await service.listWantsLists(me));
    const theirs = ok(await service.createWantsList(someoneElse, { name: 'Theirs' }));

    const r = await service.moveWantsItems(me, main.id, theirs.id, [p1]);

    expect(r.success).toBe(false);
    expect(await itemsIn(main.id)).toHaveLength(1);
  });
});

describe('list visibility settings', () => {
  it('creates a list with the chosen visibility', async () => {
    const list = ok(await service.createWantsList(me, {
      name: 'Buy list',
      visibility: { level: 'private', allowInMatching: false, allowWhoWants: false, allowDiscordCommands: false },
      hideValue: true,
    }));
    expect(list.visibility).toEqual({
      level: 'private', allowInMatching: false, allowWhoWants: false, allowDiscordCommands: false,
    });
    expect(list.hideValue).toBe(true);
  });

  it('creates a list public and fully open by default', async () => {
    const list = ok(await service.createWantsList(me, { name: 'Cube' }));
    expect(list.visibility).toEqual({
      level: 'public', allowInMatching: true, allowWhoWants: true, allowDiscordCommands: true,
    });
    expect(list.hideValue).toBe(false);
  });

  it('changes only the settings that were sent', async () => {
    const list = ok(await service.createWantsList(me, { name: 'Cube' }));

    const updated = ok(await service.updateWantsList(list.id, me, {
      visibility: { level: 'unlisted', allowWhoWants: false },
      hideValue: true,
    }));

    expect(updated.visibility).toEqual({
      level: 'unlisted', allowInMatching: true, allowWhoWants: false, allowDiscordCommands: true,
    });
    expect(updated.hideValue).toBe(true);
    expect(updated.name).toBe('Cube');
  });

  it('lets the Main list be made private', async () => {
    const [main] = ok(await service.listWantsLists(me));
    const updated = ok(await service.updateWantsList(main.id, me, { visibility: { level: 'private' } }));
    expect(updated.visibility.level).toBe('private');
    expect(updated.isDefault).toBe(true);
  });

  it('refuses a level that is not public, unlisted or private', async () => {
    const list = ok(await service.createWantsList(me, { name: 'Cube' }));
    const r = await service.updateWantsList(list.id, me, { visibility: { level: 'friends' as any } });
    expect(r.success).toBe(false);
    const created = await service.createWantsList(me, { name: 'Other', visibility: { level: 'nonsense' as any } });
    expect(created.success).toBe(false);
  });
});

describe('getWantsList (one list by ID, for a given viewer)', () => {
  it('returns the list to its owner, whatever its visibility', async () => {
    const list = ok(await service.createWantsList(me, { name: 'Secret', visibility: { level: 'private' } }));
    const found = ok(await service.getWantsList(list.id, me));
    expect(found).toMatchObject({ id: list.id, name: 'Secret', userId: me });
  });

  it('returns a public or unlisted list to anyone, signed in or not', async () => {
    const open = ok(await service.createWantsList(me, { name: 'Open' }));
    const linkOnly = ok(await service.createWantsList(me, { name: 'Link only', visibility: { level: 'unlisted' } }));

    expect(ok(await service.getWantsList(open.id, someoneElse))?.id).toBe(open.id);
    expect(ok(await service.getWantsList(open.id))?.id).toBe(open.id);
    expect(ok(await service.getWantsList(linkOnly.id))?.id).toBe(linkOnly.id);
  });

  it('denies a private list to everyone else', async () => {
    const list = ok(await service.createWantsList(me, { name: 'Secret', visibility: { level: 'private' } }));

    const asStranger = await service.getWantsList(list.id, someoneElse);
    expect(asStranger.success).toBe(false);
    if (!asStranger.success) expect(asStranger.error).toMatch(/private/i);

    expect((await service.getWantsList(list.id)).success).toBe(false);
  });

  it('returns null for an ID that is not a list', async () => {
    expect(ok(await service.getWantsList('00000000-0000-0000-0000-000000000000', me))).toBeNull();
  });

  it('includes the card counts', async () => {
    const list = ok(await service.createWantsList(me, { name: 'Counted' }));
    await want(me, p1, { quantity: 3, wantsListId: list.id });
    expect(ok(await service.getWantsList(list.id, me))).toMatchObject({ itemCount: 1, totalQuantity: 3 });
  });
});
