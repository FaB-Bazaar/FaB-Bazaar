/**
 * Integration tests: wants-list visibility in the queries that show one
 * person's wants to another. A private list counts only for its owner; each
 * use (who-wants, trade matching) also has its own switch.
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
import { PostgresWantsService } from './PostgresWantsService';
import { PostgresInventoryService } from '../inventory/PostgresInventoryService';

const wantsService = new PostgresWantsService();
const inventoryService = new PostgresInventoryService();

let printingId: string;
let me: string;     // the viewer
let them: string;   // the person whose wants are being looked at
let storeId: string;

beforeAll(async () => {
  const rows = await db.select({ id: printings.printingId }).from(printings).orderBy(desc(printings.printingId)).limit(2);
  if (rows.length < 2) throw new Error('Need ≥2 printings in DB');
  printingId = rows[1].id; // second from the end: the multi-list files use the last
});

async function makeUser() {
  const id = crypto.randomUUID();
  await db.insert(users).values({ id, username: `test-${id}` });
  return id;
}

type ListOpts = { level?: 'public' | 'unlisted' | 'private'; allowInMatching?: boolean; allowWhoWants?: boolean };

/** A named list for `userId` wanting `quantity` copies of the printing. */
async function listWanting(userId: string, name: string, quantity: number, opts: ListOpts = {}) {
  const id = nanoid(21);
  await db.insert(wantsLists).values({
    id, userId, name, slug: name.toLowerCase(),
    visibilityLevel: opts.level ?? 'public',
    allowInMatching: opts.allowInMatching ?? true,
    allowWhoWants: opts.allowWhoWants ?? true,
  });
  await db.insert(wantsItems).values({ id: nanoid(21), userId, wantsListId: id, printingId, quantity });
  return id;
}

async function giveForTrade(userId: string, quantity: number) {
  const binderId = nanoid(21);
  await db.insert(binders).values({ id: binderId, userId, name: `Trade binder ${binderId}` });
  await db.insert(inventoryItems).values({ id: nanoid(21), userId, binderId, printingId, quantity, forTrade: true });
}

beforeEach(async () => {
  me = await makeUser();
  them = await makeUser();
  storeId = nanoid(21);
  await db.insert(locations).values({
    id: storeId, category: 'store', name: 'Test Store', addressLine1: '1 St', addressCity: 'Town', addressCountry: 'US',
  });
  await db.insert(userFollowedStores).values([
    { userId: me, locationId: storeId },
    { userId: them, locationId: storeId },
  ]);
});

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, [me, them]));
  await db.delete(locations).where(eq(locations.id, storeId));
});

const whoWants = async () => {
  const r = await wantsService.getWhoWantsPrintings([printingId], {}, { skip: 0, limit: 500 });
  if (!r.success) throw new Error(r.error);
  return r.data.wanters.find((w) => w.user_id === them) as any;
};

describe('who wants', () => {
  it('counts only the lists that are open to it', async () => {
    await listWanting(them, 'Open', 2);
    await listWanting(them, 'Secret', 3, { level: 'private' });
    await listWanting(them, 'Quiet', 4, { allowWhoWants: false });

    const found = await whoWants();

    expect(found.wanted_cards).toHaveLength(1);
    expect(found.wanted_cards[0].quantity).toBe(2);
  });

  it('counts an unlisted list', async () => {
    await listWanting(them, 'Linkonly', 2, { level: 'unlisted' });
    expect((await whoWants()).wanted_cards[0].quantity).toBe(2);
  });

  it('leaves the person out entirely when none of their lists are open to it', async () => {
    await listWanting(them, 'Secret', 3, { level: 'private' });
    expect(await whoWants()).toBeUndefined();
  });
});

describe('one-to-one trade matches', () => {
  const tradeMatches = async () => {
    const r = await inventoryService.getUserTradeMatches(me, them, 'exact');
    if (!r.success) throw new Error(r.error);
    return r.data;
  };

  it('"they want, you have" ignores their private list and lists with matching off', async () => {
    await listWanting(them, 'Secret', 3, { level: 'private' });
    await listWanting(them, 'Quiet', 3, { allowInMatching: false });
    await giveForTrade(me, 5);

    expect((await tradeMatches()).theyWantYouHave).toEqual([]);
  });

  it('"they want, you have" counts only their open lists', async () => {
    await listWanting(them, 'Open', 2);
    await listWanting(them, 'Secret', 3, { level: 'private' });
    await giveForTrade(me, 5);

    const { theyWantYouHave } = await tradeMatches();
    expect(theyWantYouHave.map((c) => [c.printingId, c.quantity])).toEqual([[printingId, 2]]);
  });

  it('"they have, you want" still uses MY private list — it counts for me', async () => {
    await listWanting(me, 'Secret', 3, { level: 'private', allowInMatching: false });
    await giveForTrade(them, 5);

    const { theyHaveYouWant } = await tradeMatches();
    expect(theyHaveYouWant.map((c) => [c.printingId, c.quantity])).toEqual([[printingId, 3]]);
  });
});

describe('store trade matches', () => {
  const storeMatch = async () => {
    const r = await inventoryService.getStoreTradeMatches(storeId, me);
    if (!r.success) throw new Error(r.error);
    return r.data.find((m) => m.userId === them);
  };

  it('"they want, you have" ignores their private list', async () => {
    await listWanting(them, 'Secret', 3, { level: 'private' });
    await giveForTrade(me, 5);

    expect(await storeMatch()).toBeUndefined();
  });

  it('"they have, you want" still uses MY private list', async () => {
    await listWanting(me, 'Secret', 3, { level: 'private', allowInMatching: false });
    await giveForTrade(them, 5);

    const match = await storeMatch();
    expect(match?.theyHaveYouWant).toHaveLength(1);
    expect(match?.theyHaveYouWant[0].quantity).toBe(3);
  });

  it('"who at this store has what I want" still uses MY private list', async () => {
    await listWanting(me, 'Secret', 3, { level: 'private', allowInMatching: false });
    await giveForTrade(them, 5);

    const r = await inventoryService.getStoreWantMatches(storeId, me);
    if (!r.success) throw new Error(r.error);
    expect(r.data).toHaveLength(1);
    expect(r.data[0].wantedQuantity).toBe(3);
  });
});

describe('reading someone\'s wants', () => {
  let secretId: string;

  beforeEach(async () => {
    await listWanting(them, 'Open', 2);
    secretId = await listWanting(them, 'Secret', 3, { level: 'private' });
    // viewable, just not used for matching: still shown on the page
    await listWanting(them, 'Quiet', 4, { allowInMatching: false });
  });

  const read = async (filters?: Record<string, unknown>) => {
    const r = await wantsService.getUserWants(them, filters as any);
    if (!r.success) throw new Error(r.error);
    return r.data;
  };

  it('shows other people only the viewable lists, added up', async () => {
    const data = await read();
    expect(data.total).toBe(1);
    expect(data.items[0].quantity).toBe(6); // Open 2 + Quiet 4, not Secret 3
  });

  it('shows a signed-in stranger the same as an anonymous one', async () => {
    expect((await read({ viewerId: me })).items[0].quantity).toBe(6);
  });

  it('shows the owner every list of theirs', async () => {
    expect((await read({ viewerId: them })).items[0].quantity).toBe(9);
  });

  it('returns nothing when someone else asks for a private list by id', async () => {
    expect((await read({ wantsListId: secretId })).items).toEqual([]);
    expect((await read({ wantsListId: secretId, viewerId: me })).items).toEqual([]);
  });

  it('returns a private list to its owner by id', async () => {
    const data = await read({ wantsListId: secretId, viewerId: them });
    expect(data.items).toHaveLength(1);
    expect(data.items[0].quantity).toBe(3);
  });

  it('for Discord, counts only lists with Discord commands on', async () => {
    await db.update(wantsLists).set({ allowDiscordCommands: false }).where(eq(wantsLists.name, 'Quiet'));
    expect((await read({ purpose: 'discord' })).items[0].quantity).toBe(2);
  });

  it('counts for other people only the viewable lists', async () => {
    const total = await wantsService.getTotalWantsQuantity(them);
    expect(total.success && total.data).toBe(6);
    const own = await wantsService.getTotalWantsQuantity(them, them);
    expect(own.success && own.data).toBe(9);
  });

  it('says a person has no wants when all their lists are private', async () => {
    await db.update(wantsLists).set({ visibilityLevel: 'private' }).where(eq(wantsLists.userId, them));

    const count = await wantsService.countUserWants(them);
    expect(count.success && count.data).toBe(0);
    const own = await wantsService.countUserWants(them, them);
    expect(own.success && own.data).toBe(1);
    expect((await read()).items).toEqual([]);
  });
});
