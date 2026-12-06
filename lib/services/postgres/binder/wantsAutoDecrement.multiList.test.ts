/**
 * Integration tests: the wants auto-decrement when the added printing sits on
 * more than one of the user's wants lists.
 *
 * Copies added to a binder satisfy the highest-priority want first, then the
 * oldest, spilling into the next list — never taking the full amount from
 * every list — and the result names the lists it took from.
 *
 * Runs against the local Postgres DB. Requires POSTGRES_URL in .env.local.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, binders, wantsItems, wantsLists, printings } from '@/lib/postgres/schema';
import { PostgresBinderService } from './PostgresBinderService';

const service = new PostgresBinderService();

let userId: string;
let binderId: string;
let cubeId: string;
let printingId: string;

beforeAll(async () => {
  const [row] = await db.select({ id: printings.printingId }).from(printings).orderBy(desc(printings.printingId)).limit(1);
  if (!row) throw new Error('Need a printing in DB');
  printingId = row.id;
});

beforeEach(async () => {
  userId = crypto.randomUUID();
  binderId = crypto.randomUUID();
  cubeId = crypto.randomUUID();
  await db.insert(users).values({ id: userId, username: `test-${userId}` });
  await db.insert(binders).values({ id: binderId, userId, name: `Binder ${binderId}` });
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, userId));
});

type Priority = 'high' | 'medium' | 'low';

/** Main list wants it first (older); the Cube list wants it later. */
async function seed(main: { qty: number; priority: Priority }, cube: { qty: number; priority: Priority }) {
  await db.insert(wantsItems).values({
    id: crypto.randomUUID(), userId, printingId, quantity: main.qty, priority: main.priority,
    addedAt: new Date('2026-01-01T00:00:00Z'),
  });
  await db.insert(wantsLists).values({ id: cubeId, userId, name: 'Cube', slug: 'cube' });
  await db.insert(wantsItems).values({
    id: crypto.randomUUID(), userId, wantsListId: cubeId, printingId, quantity: cube.qty, priority: cube.priority,
    addedAt: new Date('2026-06-01T00:00:00Z'),
  });
}

async function quantities() {
  const rows = await db
    .select({ list: wantsLists.name, quantity: wantsItems.quantity })
    .from(wantsItems)
    .innerJoin(wantsLists, eq(wantsLists.id, wantsItems.wantsListId))
    .where(and(eq(wantsItems.userId, userId), eq(wantsItems.printingId, printingId)));
  return Object.fromEntries(rows.map((r) => [r.list, r.quantity]));
}

const add = async (quantity: number) => {
  const result = await service.addCardsToBinder(binderId, userId, [
    { printingId, quantity, condition: 'NM', language: 'EN' },
  ]);
  if (!result.success) throw new Error(result.error);
  return result.data;
};

describe('wants auto-decrement — the printing is on two lists', () => {
  it('takes from the higher-priority list first, then spills into the next', async () => {
    await seed({ qty: 2, priority: 'low' }, { qty: 2, priority: 'high' });

    await add(3);

    // Cube (high) is fully satisfied and removed; Main (low) gives up the rest.
    expect(await quantities()).toEqual({ Main: 1 });
  });

  it('takes from the oldest want first when priorities are equal', async () => {
    await seed({ qty: 2, priority: 'medium' }, { qty: 2, priority: 'medium' });

    await add(1);

    expect(await quantities()).toEqual({ Main: 1, Cube: 2 });
  });

  it('never removes more than was added', async () => {
    await seed({ qty: 3, priority: 'medium' }, { qty: 3, priority: 'medium' });

    await add(2);

    expect(await quantities()).toEqual({ Main: 1, Cube: 3 });
  });

  it('clears every list when more copies were added than wanted', async () => {
    await seed({ qty: 2, priority: 'low' }, { qty: 2, priority: 'high' });

    const data = await add(10);

    expect(await quantities()).toEqual({});
    expect(data.wantsRemoved).toHaveLength(1);
    expect(data.wantsRemoved![0]).toMatchObject({ printingId, quantityRemoved: 4 });
  });

  it('reports one entry per printing and names the lists it took from', async () => {
    await seed({ qty: 2, priority: 'low' }, { qty: 2, priority: 'high' });

    const data = await add(3);

    expect(data.wantsRemoved).toHaveLength(1);
    expect(data.wantsRemoved![0]).toMatchObject({
      printingId,
      quantityRemoved: 3,
      fromLists: [
        { listName: 'Cube', quantityRemoved: 2 },
        { listName: 'Main', quantityRemoved: 1 },
      ],
    });
  });
});
