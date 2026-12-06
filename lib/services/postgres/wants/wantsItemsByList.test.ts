/**
 * Integration tests: wants ITEM operations when the user has more than one
 * list. Each operation can name a list; without one:
 *   - adding goes to Main
 *   - reading / updating / removing targets the card's only copy, or Main's
 *     copy when it is on several lists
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
let mainId: string;
let cubeId: string;

const ok = <T>(r: { success: true; data: T } | { success: false; error: string }): T => {
  if (!r.success) throw new Error(r.error);
  return r.data;
};

/** { Main: qty, Cube: qty } for printing p1. */
async function quantities() {
  const rows = await db
    .select({ list: wantsLists.name, quantity: wantsItems.quantity, priority: wantsItems.priority })
    .from(wantsItems)
    .innerJoin(wantsLists, eq(wantsLists.id, wantsItems.wantsListId))
    .where(and(eq(wantsItems.userId, me), eq(wantsItems.printingId, p1)));
  return Object.fromEntries(rows.map((r) => [r.list, r.quantity]));
}

beforeAll(async () => {
  // Third printing by id: wantsLists.test.ts uses the first two.
  const rows = await db.select({ id: printings.printingId }).from(printings).orderBy(asc(printings.printingId)).limit(3);
  if (rows.length < 3) throw new Error('Need ≥3 printings in DB');
  p1 = rows[2].id;
});

beforeEach(async () => {
  me = crypto.randomUUID();
  someoneElse = crypto.randomUUID();
  await db.insert(users).values([
    { id: me, username: `test-${me}` },
    { id: someoneElse, username: `test-${someoneElse}` },
  ]);
  mainId = ok(await service.listWantsLists(me))[0].id;
  cubeId = ok(await service.createWantsList(me, { name: 'Cube' })).id;
});

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, [me, someoneElse]));
});

describe('addWantsItem', () => {
  it('adds to the named list', async () => {
    const result = ok(await service.addWantsItem(me, { printingId: p1, quantity: 2, wantsListId: cubeId }));
    expect(result.action).toBe('created');
    expect(result.item.wantsListId).toBe(cubeId);
    expect(await quantities()).toEqual({ Cube: 2 });
  });

  it('adds to Main when no list is named, even if the card is already on another list', async () => {
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 2, wantsListId: cubeId }));

    const result = ok(await service.addWantsItem(me, { printingId: p1, quantity: 1 }));

    expect(result.action).toBe('created');
    expect(result.item.wantsListId).toBe(mainId);
    expect(await quantities()).toEqual({ Cube: 2, Main: 1 });
  });

  it('adds to the quantity when the card is already on that list', async () => {
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 2, wantsListId: cubeId }));
    const result = ok(await service.addWantsItem(me, { printingId: p1, quantity: 3, wantsListId: cubeId }));
    expect(result.action).toBe('updated');
    expect(await quantities()).toEqual({ Cube: 5 });
  });

  it('refuses a list that belongs to someone else', async () => {
    const theirs = ok(await service.createWantsList(someoneElse, { name: 'Theirs' }));
    const r = await service.addWantsItem(me, { printingId: p1, wantsListId: theirs.id });
    expect(r.success).toBe(false);
    expect(await quantities()).toEqual({});
  });
});

describe('with the card on both lists', () => {
  beforeEach(async () => {
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 2 }));
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 4, wantsListId: cubeId }));
  });

  it('getWantsItem reads the named list', async () => {
    expect(ok(await service.getWantsItem(me, p1, cubeId))).toMatchObject({ quantity: 4, wantsListId: cubeId });
  });

  it('getWantsItem reads Main when no list is named', async () => {
    expect(ok(await service.getWantsItem(me, p1))).toMatchObject({ quantity: 2, wantsListId: mainId });
  });

  it('updateWantsItem changes only the named list', async () => {
    ok(await service.updateWantsItem(me, p1, { quantity: 9 }, cubeId));
    expect(await quantities()).toEqual({ Main: 2, Cube: 9 });
  });

  it('updateWantsItem changes only Main when no list is named', async () => {
    ok(await service.updateWantsItem(me, p1, { quantity: 7 }));
    expect(await quantities()).toEqual({ Main: 7, Cube: 4 });
  });

  it('removeWantsItem removes only from the named list', async () => {
    ok(await service.removeWantsItem(me, p1, undefined, cubeId));
    expect(await quantities()).toEqual({ Main: 2 });
  });

  it('removeWantsItem removes only from Main when no list is named', async () => {
    ok(await service.removeWantsItem(me, p1));
    expect(await quantities()).toEqual({ Cube: 4 });
  });

  it('removeWantsItem reduces only the named list by a quantity', async () => {
    const result = ok(await service.removeWantsItem(me, p1, 1, cubeId));
    expect(result).toMatchObject({ action: 'reduced', remainingQuantity: 3 });
    expect(await quantities()).toEqual({ Main: 2, Cube: 3 });
  });
});

describe('with the card only on a non-Main list', () => {
  beforeEach(async () => {
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 4, wantsListId: cubeId }));
  });

  it('finds it without naming the list', async () => {
    expect(ok(await service.getWantsItem(me, p1))).toMatchObject({ quantity: 4, wantsListId: cubeId });
  });

  it('updates it without naming the list', async () => {
    ok(await service.updateWantsItem(me, p1, { priority: 'high' }));
    expect(ok(await service.getWantsItem(me, p1, cubeId))?.priority).toBe('high');
  });

  it('removes it without naming the list', async () => {
    ok(await service.removeWantsItem(me, p1));
    expect(await quantities()).toEqual({});
  });
});

describe('getUserWants', () => {
  beforeEach(async () => {
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 2 }));
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 4, wantsListId: cubeId }));
  });

  it('returns only the named list\'s cards', async () => {
    const result = ok(await service.getUserWants(me, { wantsListId: cubeId }));
    expect(result.total).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ printingId: p1, quantity: 4, wantsListId: cubeId });
  });

  it('without a list, shows a card that is on two lists once, with the lists added up', async () => {
    ok(await service.updateWantsItem(me, p1, { priority: 'high' }, cubeId));

    const result = ok(await service.getUserWants(me));

    expect(result.total).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ printingId: p1, quantity: 6, priority: 'high' });
    // on several lists, so it belongs to no single one
    expect(result.items[0].wantsListId).toBeUndefined();
  });

  it('without a list, a card on one list still says which list it is on', async () => {
    ok(await service.removeWantsItem(me, p1, undefined, mainId));

    const result = ok(await service.getUserWants(me));

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ printingId: p1, quantity: 4, wantsListId: cubeId });
  });

  it('without a list, the priority filter uses the highest priority across lists', async () => {
    ok(await service.updateWantsItem(me, p1, { priority: 'high' }, cubeId));
    ok(await service.updateWantsItem(me, p1, { priority: 'low' }, mainId));

    expect(ok(await service.getUserWants(me, { priority: 'high' })).items).toHaveLength(1);
    expect(ok(await service.getUserWants(me, { priority: 'low' })).items).toHaveLength(0);
  });

  it('returns nothing for a list that belongs to someone else', async () => {
    const theirs = ok(await service.createWantsList(someoneElse, { name: 'Theirs' }));
    ok(await service.addWantsItem(someoneElse, { printingId: p1, wantsListId: theirs.id }));

    const result = ok(await service.getUserWants(me, { wantsListId: theirs.id }));
    expect(result.items).toEqual([]);
  });
});

describe('counts with the card on both lists', () => {
  beforeEach(async () => {
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 2, priority: 'high' }));
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 4, wantsListId: cubeId }));
  });

  it('counts the card once as a unique want', async () => {
    expect(ok(await service.countUserWants(me))).toBe(1);
  });

  it('adds the copies up across lists', async () => {
    expect(ok(await service.getTotalWantsQuantity(me))).toBe(6);
  });

  it('reports one unique card and six copies in the stats', async () => {
    const stats = ok(await service.getWantsStats(me));
    expect(stats).toMatchObject({ totalUniqueCards: 1, totalCardQuantity: 6, highPriorityUniqueCount: 1 });
  });
});

describe('acquireWantsToBinder', () => {
  let binderId: string;

  const inBinder = async () => {
    const { inventoryItems } = await import('@/lib/postgres/schema');
    const rows = await db
      .select({ quantity: inventoryItems.quantity })
      .from(inventoryItems)
      .where(and(eq(inventoryItems.binderId, binderId), eq(inventoryItems.printingId, p1)));
    return rows.reduce((n, r) => n + r.quantity, 0);
  };

  beforeEach(async () => {
    const { binders } = await import('@/lib/postgres/schema');
    binderId = crypto.randomUUID();
    await db.insert(binders).values({ id: binderId, userId: me, name: `Binder ${binderId}` });
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 2 }));
    ok(await service.addWantsItem(me, { printingId: p1, quantity: 4, wantsListId: cubeId }));
  });

  it('takes the card off the named list only', async () => {
    const result = ok(await service.acquireWantsToBinder(me, binderId, [
      { printingId: p1, quantity: 3, wantsListId: cubeId },
    ]));

    expect(result.results[0]).toMatchObject({ success: true, quantity: 3, remainingWanted: 1 });
    expect(await quantities()).toEqual({ Main: 2, Cube: 1 });
    expect(await inBinder()).toBe(3);
  });

  it('takes the card off Main when no list is named', async () => {
    ok(await service.acquireWantsToBinder(me, binderId, [{ printingId: p1, quantity: 2 }]));

    expect(await quantities()).toEqual({ Cube: 4 });
    expect(await inBinder()).toBe(2);
  });

  it('never acquires more than the chosen list wants', async () => {
    const result = ok(await service.acquireWantsToBinder(me, binderId, [
      { printingId: p1, quantity: 10, wantsListId: cubeId },
    ]));

    expect(result.results[0]).toMatchObject({ quantity: 4, remainingWanted: 0 });
    expect(await quantities()).toEqual({ Main: 2 });
    expect(await inBinder()).toBe(4);
  });
});
