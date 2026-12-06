/**
 * Integration tests for the wants-lists schema (migration 0142).
 *
 * A user's wants now live in named lists (wants_lists), the way inventory
 * lives in binders. Phase 1 changes no behaviour: every user's existing wants
 * sit in one default list, and a wants item written WITHOUT a list lands in
 * the user's default list (created on demand) — a database guarantee, so
 * every existing writer keeps working unchanged.
 *
 * Runs against the local Postgres DB. Requires POSTGRES_URL in .env.local.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, wantsItems, wantsLists, printings } from '@/lib/postgres/schema';

let userId: string;
let printingA: string;
let printingB: string;

const listsOf = (uid: string) => db.select().from(wantsLists).where(eq(wantsLists.userId, uid));

const addWant = (printingId: string, extra: Record<string, unknown> = {}) =>
  db
    .insert(wantsItems)
    .values({ id: crypto.randomUUID(), userId, printingId, quantity: 1, ...extra } as any)
    .returning();

const newList = async (name: string, extra: Record<string, unknown> = {}) => {
  const [list] = await db
    .insert(wantsLists)
    .values({ id: crypto.randomUUID(), userId, name, slug: name.toLowerCase(), ...extra } as any)
    .returning();
  return list;
};

beforeAll(async () => {
  const rows = await db.select({ id: printings.printingId }).from(printings).limit(2);
  if (rows.length < 2) throw new Error('Need at least 2 printings in DB');
  [printingA, printingB] = rows.map((r) => r.id);
});

beforeEach(async () => {
  userId = crypto.randomUUID();
  await db.insert(users).values({ id: userId, username: `test-${userId}` });
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, userId));
});

describe('backfill', () => {
  it('leaves no wants item without a list', async () => {
    const [{ orphans }] = await db
      .select({ orphans: sql<number>`count(*)::int` })
      .from(wantsItems)
      .where(sql`${wantsItems.wantsListId} IS NULL`);
    expect(orphans).toBe(0);
  });

  it('never puts an item in a list owned by someone else', async () => {
    const [{ mismatched }] = await db
      .select({ mismatched: sql<number>`count(*)::int` })
      .from(wantsItems)
      .innerJoin(wantsLists, eq(wantsLists.id, wantsItems.wantsListId))
      .where(sql`${wantsLists.userId} <> ${wantsItems.userId}`);
    expect(mismatched).toBe(0);
  });
});

describe('default list', () => {
  it('creates a default "Main" list the first time a want is added without a list', async () => {
    expect(await listsOf(userId)).toHaveLength(0);

    const [item] = await addWant(printingA);

    const lists = await listsOf(userId);
    expect(lists).toHaveLength(1);
    expect(lists[0]).toMatchObject({ name: 'Main', slug: 'main', isDefault: true, visibilityLevel: 'public' });
    expect(item.wantsListId).toBe(lists[0].id);
  });

  it('reuses the same default list for later wants', async () => {
    const [first] = await addWant(printingA);
    const [second] = await addWant(printingB);

    expect(second.wantsListId).toBe(first.wantsListId);
    expect(await listsOf(userId)).toHaveLength(1);
  });

  it('allows only one default list per user', async () => {
    await newList('Main', { isDefault: true });
    await expect(newList('Other', { isDefault: true })).rejects.toThrow();
  });
});

describe('several lists', () => {
  it('lets the same printing sit on two different lists', async () => {
    const [inMain] = await addWant(printingA);
    const cube = await newList('Cube');

    const [inCube] = await addWant(printingA, { wantsListId: cube.id });

    expect(inCube.wantsListId).toBe(cube.id);
    expect(inCube.wantsListId).not.toBe(inMain.wantsListId);
  });

  it('still refuses the same printing twice on one list', async () => {
    await addWant(printingA);
    await expect(addWant(printingA)).rejects.toThrow();
  });

  it('refuses an item in a list that belongs to another user', async () => {
    const otherId = crypto.randomUUID();
    await db.insert(users).values({ id: otherId, username: `test-${otherId}` });
    try {
      const [theirs] = await db
        .insert(wantsLists)
        .values({ id: crypto.randomUUID(), userId: otherId, name: 'Theirs', slug: 'theirs' } as any)
        .returning();
      await expect(addWant(printingA, { wantsListId: theirs.id })).rejects.toThrow();
    } finally {
      await db.delete(users).where(eq(users.id, otherId));
    }
  });

  it('refuses two lists with the same slug for one user', async () => {
    await newList('Cube');
    await expect(newList('Cube')).rejects.toThrow();
  });

  it('removes a list\'s items when the list is deleted', async () => {
    const cube = await newList('Cube');
    await addWant(printingA, { wantsListId: cube.id });

    await db.delete(wantsLists).where(eq(wantsLists.id, cube.id));

    const left = await db
      .select()
      .from(wantsItems)
      .where(and(eq(wantsItems.userId, userId), eq(wantsItems.printingId, printingA)));
    expect(left).toHaveLength(0);
  });
});

describe('list settings', () => {
  it('starts a new list public, discoverable and unpinned', async () => {
    const list = await newList('Cube');
    expect(list).toMatchObject({
      isDefault: false,
      visibilityLevel: 'public',
      allowInMatching: true,
      allowWhoWants: true,
      allowDiscordCommands: true,
      hideValue: false,
      pinnedInNav: false,
      archived: false,
    });
  });
});
