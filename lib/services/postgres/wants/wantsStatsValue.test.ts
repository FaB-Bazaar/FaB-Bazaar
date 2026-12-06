/**
 * Integration test: the wants stats' estimated value uses tcg_low — THE price
 * (project rule) — falling back to tcg_market only when a printing has no low
 * price. It used to sum tcg_market, which reads ~2x higher on cheap cards.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '@/lib/postgres/db';
import { users, wantsItems, printings } from '@/lib/postgres/schema';
import { PostgresWantsService } from './PostgresWantsService';

const service = new PostgresWantsService();

let userId: string;
let lowAndMarket: string; // tcg_low 3, tcg_market 10
let marketOnly: string;   // no tcg_low, tcg_market 5
let unpriced: string;     // neither
const testPrintingIds: string[] = [];

beforeAll(async () => {
  const [card] = await db.selectDistinct({ cardUniqueId: printings.cardUniqueId }).from(printings).limit(1);
  if (!card) throw new Error('Need a card in DB');
  const mk = async (prices: { tcgLow?: number | null; tcgMarket?: number | null }) => {
    const id = nanoid(21);
    await db.insert(printings).values({
      printingId: id, cardUniqueId: card.cardUniqueId, set: 'tst', edition: 'N', foiling: 'S', rarity: 'C',
      lssPrintId: `test-${id}`, // provisional, so anchor-columns.test never counts it as an orphan
      ...prices,
    });
    testPrintingIds.push(id);
    return id;
  };
  lowAndMarket = await mk({ tcgLow: 3, tcgMarket: 10 });
  marketOnly = await mk({ tcgLow: null, tcgMarket: 5 });
  unpriced = await mk({ tcgLow: null, tcgMarket: null });
});

afterAll(async () => {
  await db.delete(printings).where(inArray(printings.printingId, testPrintingIds));
});

beforeEach(async () => {
  userId = crypto.randomUUID();
  await db.insert(users).values({ id: userId, username: `test-${userId}` });
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, userId));
});

const want = (printingId: string, quantity: number) =>
  db.insert(wantsItems).values({ id: crypto.randomUUID(), userId, printingId, quantity });

const estimatedValue = async () => {
  const r = await service.getWantsStats(userId);
  if (!r.success) throw new Error(r.error);
  return r.data.totalEstimatedValue;
};

describe('getWantsStats — totalEstimatedValue', () => {
  it('sums tcg_low, not tcg_market', async () => {
    await want(lowAndMarket, 2);
    expect(await estimatedValue()).toBe(6); // 2 x 3, not 2 x 10
  });

  it('falls back to tcg_market only when there is no low price', async () => {
    await want(marketOnly, 2);
    expect(await estimatedValue()).toBe(10);
  });

  it('counts an unpriced card as nothing', async () => {
    await want(lowAndMarket, 1);
    await want(unpriced, 4);
    expect(await estimatedValue()).toBe(3);
  });
});
