/**
 * Integration test: the foiling filter also takes 'marvel' (stored as a rarity)
 * and 'ea' (stored as a flag), because players pick all of them from one list.
 * Values are OR'd. Runs against local Postgres.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { cards, printings } from '@/lib/postgres/schema';
import { PostgresPrintingsService } from './PostgresPrintingsService';

const service = new PostgresPrintingsService();
const token = `zzfoiltest${crypto.randomUUID().slice(0, 8)}`;
const cardId = `${token}-card`;

const FIXTURES = [
  { key: 'plain', foiling: 's', rarity: 'c' },
  { key: 'rainbow', foiling: 'r', rarity: 'c' },
  { key: 'cold', foiling: 'c', rarity: 'l' },
  { key: 'marvel', foiling: 'c', rarity: 'v' },
  { key: 'ea', foiling: 's', rarity: 'p', isExtendedArt: true },
  { key: 'gold', foiling: 'g', rarity: 'p' },
];

const search = async (foilings: string[], extra = {}) => {
  const r = await service.searchPrintings({ name: token, foilings, ...extra }, { groupByCard: false, limit: 50 });
  if (!r.success) throw new Error(r.error);
  return r.data.printings.map((p) => p.printing_id.replace(`${token}-`, '')).sort();
};

describe('PostgresPrintingsService — foiling filter', () => {
  beforeAll(async () => {
    await db.insert(cards).values({ cardUniqueId: cardId, name: token, displayName: token });
    await db.insert(printings).values(FIXTURES.map(({ key, ...f }) => ({
      printingId: `${token}-${key}`, cardUniqueId: cardId, collectorNumber: 'ZZF001', set: 'wtr', edition: 'n', ...f,
    })) as any);
  });
  afterAll(async () => {
    await db.delete(printings).where(eq(printings.cardUniqueId, cardId)); // no cascade from cards
    await db.delete(cards).where(eq(cards.cardUniqueId, cardId));
  });

  it('plain foiling codes work as before', async () => {
    expect(await search(['c'])).toEqual(['cold', 'marvel']);
    expect(await search(['g'])).toEqual(['gold']);
  });

  it('marvel and ea find their printings', async () => {
    expect(await search(['marvel'])).toEqual(['marvel']);
    expect(await search(['ea'])).toEqual(['ea']);
  });

  it('several values mean any of them', async () => {
    expect(await search(['marvel', 'ea', 'r'])).toEqual(['ea', 'marvel', 'rainbow']);
  });

  it('still narrows by the other filters', async () => {
    expect(await search(['marvel', 'ea'], { rarities: ['p'] })).toEqual(['ea']);
  });
});
