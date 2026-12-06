/**
 * Integration tests: store trade matching when a user has the same printing
 * on more than one wants list. The lists add up — no doubled owner
 * quantities, no duplicate cards, and "how many I want" is the sum.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { desc, eq, inArray } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '@/lib/postgres/db';
import {
  users, binders, inventoryItems, wantsItems, wantsLists, locations, userFollowedStores, printings,
} from '@/lib/postgres/schema';
import { PostgresInventoryService } from './PostgresInventoryService';

const service = new PostgresInventoryService();

let printingId: string;
let me: string;
let other: string;
let storeId: string;

beforeAll(async () => {
  const [row] = await db.select({ id: printings.printingId }).from(printings).orderBy(desc(printings.printingId)).limit(1);
  if (!row) throw new Error('Need a printing in DB');
  printingId = row.id;
});

async function makeUser(): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(users).values({ id, username: `test-${id}` });
  return id;
}

async function giveForTrade(userId: string, quantity: number) {
  const binderId = nanoid(21);
  await db.insert(binders).values({ id: binderId, userId, name: `Trade binder ${binderId}` });
  await db.insert(inventoryItems).values({ id: nanoid(21), userId, binderId, printingId, quantity, forTrade: true });
}

/** `userId` wants the printing on their Main list AND on a second list. */
async function wantOnTwoLists(userId: string, mainQty: number, cubeQty: number) {
  await db.insert(wantsItems).values({ id: nanoid(21), userId, printingId, quantity: mainQty });
  const cubeId = nanoid(21);
  await db.insert(wantsLists).values({ id: cubeId, userId, name: 'Cube', slug: 'cube' });
  await db.insert(wantsItems).values({ id: nanoid(21), userId, wantsListId: cubeId, printingId, quantity: cubeQty });
}

beforeEach(async () => {
  me = await makeUser();
  other = await makeUser();
  storeId = nanoid(21);
  await db.insert(locations).values({
    id: storeId, category: 'store', name: 'Test Store', addressLine1: '1 St', addressCity: 'Town', addressCountry: 'US',
  });
  await db.insert(userFollowedStores).values([
    { userId: me, locationId: storeId },
    { userId: other, locationId: storeId },
  ]);
});

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, [me, other]));
  await db.delete(locations).where(eq(locations.id, storeId));
});

describe('getStoreWantMatches — my printing is on two of my lists', () => {
  it('shows the card once, wanting the sum, without doubling the owner\'s copies', async () => {
    await wantOnTwoLists(me, 2, 3);
    await giveForTrade(other, 4);

    const res = await service.getStoreWantMatches(storeId, me);
    if (!res.success) throw new Error(res.error);

    expect(res.data).toHaveLength(1);
    expect(res.data[0].wantedQuantity).toBe(5);
    expect(res.data[0].owners).toHaveLength(1);
    expect(res.data[0].owners[0]).toMatchObject({ userId: other, quantity: 4 });
  });
});

describe('getStoreTradeMatches — a printing is on two wants lists', () => {
  it('they have, I want: the quantity is everything I want across my lists', async () => {
    await wantOnTwoLists(me, 2, 3);
    await giveForTrade(other, 4);

    const res = await service.getStoreTradeMatches(storeId, me);
    if (!res.success) throw new Error(res.error);

    const match = res.data.find((m) => m.userId === other)!;
    expect(match.theyHaveYouWant).toHaveLength(1);
    expect(match.theyHaveYouWant[0]).toMatchObject({ printingId, quantity: 5 });
  });

  it('they want, I have: the card is listed once for that person', async () => {
    await wantOnTwoLists(other, 1, 1);
    await giveForTrade(me, 2);

    const res = await service.getStoreTradeMatches(storeId, me);
    if (!res.success) throw new Error(res.error);

    const match = res.data.find((m) => m.userId === other)!;
    expect(match.theyWantYouHave).toHaveLength(1);
    expect(match.theyWantYouHave[0]).toMatchObject({ printingId, quantity: 2 });
  });
});
