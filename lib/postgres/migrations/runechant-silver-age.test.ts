/**
 * Pins migration 0147: the six common IAR "Runechant of …" auras are Silver
 * Age and Commoner legal; the majestic Runechant of Greed is not.
 *
 * They were spoiled a set early (Marvel versions pulled from Omens packs with
 * IAR collector numbers, plus a GEM promo), so apply_provisional_legality()
 * flagged them from a Marvel / promo-rarity printing (CC / Blitz / LL only).
 * The common IAR printings arrived later, but the
 * function only ever touches all-false rows, so the Silver Age and Commoner
 * flags stayed false — a winning Silver Age list could not be added to a deck.
 *
 * Runs against the local DB (POSTGRES_URL via vitest.setup.ts).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { cards } from '@/lib/postgres/schema';

const MIGRATION = path.join(process.cwd(), 'lib/postgres/migrations/0147_runechant_commons_silver_age.sql');
const rand = crypto.randomUUID().slice(0, 6);
const ids = {
  lust: `test-rc-lust-${rand}`,
  wrath: `test-rc-wrath-${rand}`,
  greed: `test-rc-greed-${rand}`,
  other: `test-rc-other-${rand}`,
};

async function flagsOf(cardUniqueId: string) {
  const r = await db.execute(sql`SELECT silver_age_legal, commoner_legal, cc_legal FROM cards WHERE card_unique_id = ${cardUniqueId}`);
  return r.rows[0] as { silver_age_legal: boolean; commoner_legal: boolean; cc_legal: boolean };
}

beforeAll(async () => {
  const card = (cardUniqueId: string, name: string) => ({
    cardUniqueId, name, displayName: name, types: ['runeblade', 'instant', 'aura'], classes: ['runeblade'],
    ccLegal: true, blitzLegal: true, llLegal: true,
  });
  await db.insert(cards).values([
    card(ids.lust, 'runechant of lust'),
    card(ids.wrath, 'runechant of wrath'),
    card(ids.greed, 'runechant of greed'),
    card(ids.other, `runechant of test ${rand}`),
  ]);
  await db.execute(sql.raw(readFileSync(MIGRATION, 'utf8')));
});

afterAll(async () => {
  await db.delete(cards).where(inArray(cards.cardUniqueId, Object.values(ids)));
});

describe('migration 0147: common Runechant auras are Silver Age + Commoner legal', () => {
  it('flips the common Runechants', async () => {
    expect(await flagsOf(ids.lust)).toEqual({ silver_age_legal: true, commoner_legal: true, cc_legal: true });
    expect(await flagsOf(ids.wrath)).toEqual({ silver_age_legal: true, commoner_legal: true, cc_legal: true });
  });

  it('leaves the majestic Runechant of Greed out of both formats', async () => {
    expect(await flagsOf(ids.greed)).toEqual({ silver_age_legal: false, commoner_legal: false, cc_legal: true });
  });

  it('touches no other card', async () => {
    expect(await flagsOf(ids.other)).toEqual({ silver_age_legal: false, commoner_legal: false, cc_legal: true });
  });

  it('the real IAR cards carry the flags: six commons legal, Greed not', async () => {
    const r = await db.execute(sql`
      SELECT lower(c.name) AS name, c.silver_age_legal, c.commoner_legal
      FROM cards c
      WHERE lower(c.name) LIKE 'runechant of %'
        AND EXISTS (SELECT 1 FROM printings p WHERE p.card_unique_id = c.card_unique_id AND p.set = 'iar')
      ORDER BY 1`);
    const legal = (r.rows as any[]).filter(x => x.silver_age_legal && x.commoner_legal).map(x => x.name);
    expect(legal).toEqual([
      'runechant of envy', 'runechant of gluttony', 'runechant of lust',
      'runechant of pride', 'runechant of sloth', 'runechant of wrath',
    ]);
  });
});
