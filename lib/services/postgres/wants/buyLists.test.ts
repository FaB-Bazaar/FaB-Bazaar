/**
 * Integration tests: BUY lists.
 *
 *  - a list is created as 'wants' (default) or 'buylist'; Main is always wants
 *  - for other people a buy list is separate from everything "wants": never in
 *    who-wants, trade matching, the combined wants view or its counts — only
 *    readable at its own address
 *  - a card on a buy list can carry an offer: a fixed amount or a percent of
 *    TCG low. Never on a wants list.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '@/lib/postgres/db';
import { users, binders, inventoryItems, wantsItems, wantsLists, printings } from '@/lib/postgres/schema';
import { PostgresWantsService } from './PostgresWantsService';
import { PostgresInventoryService } from '../inventory/PostgresInventoryService';
import { PostgresUserService } from '../user/PostgresUserService';

const wantsService = new PostgresWantsService();
const inventoryService = new PostgresInventoryService();
const userService = new PostgresUserService();

let me: string;        // the viewer
let them: string;      // the buy list's owner
let theirName: string;
let printingId: string; // tcg_low 10
const testPrintingIds: string[] = [];

const ok = <T>(r: { success: true; data: T } | { success: false; error: string }): T => {
  if (!r.success) throw new Error(r.error);
  return r.data;
};

beforeAll(async () => {
  const [card] = await db.selectDistinct({ cardUniqueId: printings.cardUniqueId }).from(printings).limit(1);
  if (!card) throw new Error('Need a card in DB');
  printingId = nanoid(21);
  await db.insert(printings).values({
    printingId, cardUniqueId: card.cardUniqueId, set: 'tst', edition: 'N', foiling: 'S', rarity: 'C',
    tcgLow: 10, tcgMarket: 25,
    lssPrintId: `test-${printingId}`, // provisional, so anchor-columns.test never counts it as an orphan
  });
  testPrintingIds.push(printingId);
});

afterAll(async () => {
  await db.delete(printings).where(inArray(printings.printingId, testPrintingIds));
});

beforeEach(async () => {
  me = crypto.randomUUID();
  them = crypto.randomUUID();
  theirName = `test-${them}`;
  await db.insert(users).values([
    { id: me, username: `test-${me}` },
    { id: them, username: theirName },
  ]);
});

afterEach(async () => {
  await db.delete(users).where(inArray(users.id, [me, them]));
});

const buyListFor = async (userId: string, name = 'Buying') =>
  ok(await wantsService.createWantsList(userId, { name, kind: 'buylist' }));

describe('list kind', () => {
  it('creates a wants list by default and a buy list when asked', async () => {
    expect(ok(await wantsService.createWantsList(them, { name: 'Trade' })).kind).toBe('wants');
    const buy = await buyListFor(them);
    expect(buy.kind).toBe('buylist');
    expect(buy.visibility.level).toBe('public'); // not private by default
  });

  it('refuses an unknown kind', async () => {
    const r = await wantsService.createWantsList(them, { name: 'X', kind: 'auction' as any });
    expect(r.success).toBe(false);
  });

  it('keeps Main a wants list', async () => {
    const [main] = ok(await wantsService.listWantsLists(them));
    expect(main).toMatchObject({ isDefault: true, kind: 'wants' });
  });

  it('reports the kind when lists are listed or fetched', async () => {
    const buy = await buyListFor(them);
    expect(ok(await wantsService.listWantsLists(them)).find((l) => l.id === buy.id)?.kind).toBe('buylist');
    expect(ok(await wantsService.getWantsList(buy.id, me))?.kind).toBe('buylist');
  });
});

describe('a buy list is separate from everything "wants" for other people', () => {
  let buyId: string;

  beforeEach(async () => {
    buyId = (await buyListFor(them)).id;
    ok(await wantsService.addWantsItem(them, { printingId, quantity: 3, wantsListId: buyId }));
  });

  it('is not in who-wants', async () => {
    const r = ok(await wantsService.getWhoWantsPrintings([printingId], {}, { skip: 0, limit: 500 }));
    expect(r.wanters.find((w) => w.user_id === them)).toBeUndefined();
  });

  it('is not in trade matching ("they want, you have")', async () => {
    const binderId = nanoid(21);
    await db.insert(binders).values({ id: binderId, userId: me, name: `B ${binderId}` });
    await db.insert(inventoryItems).values({ id: nanoid(21), userId: me, binderId, printingId, quantity: 5, forTrade: true });

    const matches = ok(await inventoryService.getUserTradeMatches(me, them, 'exact'));
    expect(matches.theyWantYouHave).toEqual([]);
  });

  it('is not in the owner\'s combined wants as others see them, nor their counts', async () => {
    expect(ok(await wantsService.getUserWants(them)).items).toEqual([]);
    expect(ok(await wantsService.getUserWants(them, { viewerId: me })).items).toEqual([]);
    expect(ok(await wantsService.countUserWants(them))).toBe(0);
    expect(ok(await wantsService.getTotalWantsQuantity(them))).toBe(0);
  });

  it('is not counted on the public profile', async () => {
    const profile = ok(await userService.getUserProfileWithStats(theirName)) as { wantsCount: number } | null;
    expect(profile?.wantsCount).toBe(0);
  });

  it('IS readable at its own address by anyone', async () => {
    const data = ok(await wantsService.getUserWants(them, { wantsListId: buyId, viewerId: me }));
    expect(data.items).toHaveLength(1);
    expect(data.items[0].quantity).toBe(3);
    expect(ok(await wantsService.getWantsList(buyId))?.id).toBe(buyId);
  });

  it('still shows in its owner\'s own combined view and counts', async () => {
    expect(ok(await wantsService.getUserWants(them, { viewerId: them })).items).toHaveLength(1);
    expect(ok(await wantsService.countUserWants(them, them))).toBe(1);
  });

  it('a wants list alongside it is unaffected', async () => {
    ok(await wantsService.addWantsItem(them, { printingId, quantity: 2 })); // Main
    const r = ok(await wantsService.getWhoWantsPrintings([printingId], {}, { skip: 0, limit: 500 }));
    const found = r.wanters.find((w) => w.user_id === them) as any;
    expect(found.wanted_cards[0].quantity).toBe(2); // only Main's 2, not the buy list's 3
  });
});

describe('an offer on a buy-list card', () => {
  let buyId: string;

  beforeEach(async () => {
    buyId = (await buyListFor(them)).id;
    ok(await wantsService.addWantsItem(them, { printingId, quantity: 1, wantsListId: buyId }));
  });

  const item = async () => ok(await wantsService.getWantsItem(them, printingId, buyId))!;
  const columns = async () => {
    const [row] = await db
      .select({ maxPrice: wantsItems.maxPrice, pricePercent: wantsItems.pricePercent })
      .from(wantsItems)
      .where(and(eq(wantsItems.wantsListId, buyId), eq(wantsItems.printingId, printingId)));
    return row;
  };

  it('can be set while adding the card', async () => {
    const other = nanoid(21);
    const [card] = await db.selectDistinct({ cardUniqueId: printings.cardUniqueId }).from(printings).limit(1);
    await db.insert(printings).values({
      printingId: other, cardUniqueId: card.cardUniqueId, set: 'tst', edition: 'N', foiling: 'R', rarity: 'C',
      tcgLow: 20, lssPrintId: `test-${other}`,
    });
    testPrintingIds.push(other);

    const added = ok(await wantsService.addWantsItem(them, {
      printingId: other, quantity: 1, wantsListId: buyId, offer: { mode: 'percent', value: 85 },
    }));
    expect(added.item).toMatchObject({ offer: { mode: 'percent', value: 85 }, offerPrice: 17 });
  });

  it('a price "if new" is put on a card new to the list, and never replaces an existing card\'s', async () => {
    // the card from beforeEach is already there, with its own price
    ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'fixed', value: 7.5 } }, buyId));
    const again = ok(await wantsService.addWantsItem(them, {
      printingId, quantity: 1, wantsListId: buyId, offerIfNew: { mode: 'percent', value: 85 },
    }));
    expect(again.item).toMatchObject({ quantity: 2, offer: { mode: 'fixed', value: 7.5 } });

    const other = nanoid(21);
    const [card] = await db.selectDistinct({ cardUniqueId: printings.cardUniqueId }).from(printings).limit(1);
    await db.insert(printings).values({
      printingId: other, cardUniqueId: card.cardUniqueId, set: 'tst', edition: 'N', foiling: 'C', rarity: 'C',
      tcgLow: 20, lssPrintId: `test-${other}`,
    });
    testPrintingIds.push(other);
    const fresh = ok(await wantsService.addWantsItem(them, {
      printingId: other, quantity: 1, wantsListId: buyId, offerIfNew: { mode: 'percent', value: 85 },
    }));
    expect(fresh.item).toMatchObject({ offer: { mode: 'percent', value: 85 }, offerPrice: 17 });
  });

  it('a price "if new" is ignored on a wants list rather than refused', async () => {
    const [main] = ok(await wantsService.listWantsLists(them));
    const r = ok(await wantsService.addWantsItem(them, { printingId, quantity: 1, wantsListId: main.id, offerIfNew: { mode: 'percent', value: 85 } }));
    expect(r.item).toMatchObject({ offer: null });
  });

  it('refuses an add with a price onto a wants list, adding nothing', async () => {
    const [main] = ok(await wantsService.listWantsLists(them));
    const r = await wantsService.addWantsItem(them, { printingId, quantity: 1, wantsListId: main.id, offer: { mode: 'fixed', value: 5 } });
    expect(r.success).toBe(false);
    expect(ok(await wantsService.getWantsItem(them, printingId, main.id))).toBeNull();
  });

  it('starts with no offer', async () => {
    expect(await item()).toMatchObject({ offer: null, offerPrice: null });
  });

  it('can be a fixed amount', async () => {
    const updated = ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'fixed', value: 7.5 } }, buyId));
    expect(updated).toMatchObject({ offer: { mode: 'fixed', value: 7.5 }, offerPrice: 7.5 });
    expect(await columns()).toEqual({ maxPrice: 7.5, pricePercent: null });
  });

  it('can be a percent of TCG low, priced from tcg_low (not market)', async () => {
    const updated = ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'percent', value: 80 } }, buyId));
    expect(updated).toMatchObject({ offer: { mode: 'percent', value: 80 }, offerPrice: 8 }); // 80% of 10
    expect(await columns()).toEqual({ maxPrice: null, pricePercent: 80 });
  });

  it('switching between the two never leaves both set', async () => {
    ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'fixed', value: 7.5 } }, buyId));
    ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'percent', value: 90 } }, buyId));
    expect(await columns()).toEqual({ maxPrice: null, pricePercent: 90 });
  });

  it('can be cleared', async () => {
    ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'fixed', value: 7.5 } }, buyId));
    const cleared = ok(await wantsService.updateWantsItem(them, printingId, { offer: null }, buyId));
    expect(cleared).toMatchObject({ offer: null, offerPrice: null });
  });

  it('is left alone by an update that does not mention it', async () => {
    ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'fixed', value: 7.5 } }, buyId));
    ok(await wantsService.updateWantsItem(them, printingId, { quantity: 4 }, buyId));
    expect(await item()).toMatchObject({ quantity: 4, offer: { mode: 'fixed', value: 7.5 } });
  });

  it('refuses a nonsense offer', async () => {
    const r = await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'fixed', value: -3 } as any }, buyId);
    expect(r.success).toBe(false);
    expect(await columns()).toEqual({ maxPrice: null, pricePercent: null });
  });

  it('is shown to a visitor reading the buy list', async () => {
    ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'percent', value: 80 } }, buyId));
    const data = ok(await wantsService.getUserWants(them, { wantsListId: buyId, viewerId: me }));
    expect(data.items[0]).toMatchObject({ offer: { mode: 'percent', value: 80 }, offerPrice: 8 });
  });

  it('cannot be set on a card that is on a wants list', async () => {
    ok(await wantsService.addWantsItem(them, { printingId, quantity: 1 })); // Main
    const [main] = ok(await wantsService.listWantsLists(them));
    const r = await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'fixed', value: 5 } }, main.id);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error).toMatch(/buy list/i);
  });

  it('is dropped when the card is moved to a wants list', async () => {
    ok(await wantsService.updateWantsItem(them, printingId, { offer: { mode: 'fixed', value: 7.5 } }, buyId));
    const [main] = ok(await wantsService.listWantsLists(them));

    ok(await wantsService.moveWantsItems(them, buyId, main.id, [printingId]));

    const [row] = await db
      .select({ maxPrice: wantsItems.maxPrice, pricePercent: wantsItems.pricePercent })
      .from(wantsItems)
      .where(and(eq(wantsItems.wantsListId, main.id), eq(wantsItems.printingId, printingId)));
    expect(row).toEqual({ maxPrice: null, pricePercent: null });
  });
});
