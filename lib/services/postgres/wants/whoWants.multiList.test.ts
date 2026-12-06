/**
 * Integration tests: "who wants" when a user has the same printing on more
 * than one wants list. The lists add up — the user appears once, the card
 * appears once, with the summed quantity and the highest priority.
 *
 * Runs against local Postgres. Requires POSTGRES_URL in .env.local.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { users, wantsItems, wantsLists } from '@/lib/postgres/schema';
import { PostgresWantsService } from './PostgresWantsService';

const service = new PostgresWantsService();

let printingId: string;
let cardId: string;
let alice: string;

beforeAll(async () => {
  // Opposite end from whoWants.test.ts (ORDER BY ... DESC) so the files never
  // share a fixture card.
  const rows = await db.execute(sql`
    SELECT printing_id, card_unique_id FROM printings ORDER BY printing_id DESC LIMIT 1`);
  const row = (rows as any).rows?.[0] ?? (rows as any)[0];
  printingId = row.printing_id;
  cardId = row.card_unique_id;
});

beforeEach(async () => {
  alice = crypto.randomUUID();
  await db.insert(users).values({ id: alice, username: `test-ml-${alice.slice(0, 8)}` });

  // Main list (created on demand): 2 copies, low priority.
  await db.insert(wantsItems).values({
    id: crypto.randomUUID(), userId: alice, printingId, quantity: 2, priority: 'low', notes: 'for the deck',
  });
  // A second list wanting the same printing: 3 copies, high priority.
  const cubeId = crypto.randomUUID();
  await db.insert(wantsLists).values({ id: cubeId, userId: alice, name: 'Cube', slug: 'cube' });
  await db.insert(wantsItems).values({
    id: crypto.randomUUID(), userId: alice, wantsListId: cubeId, printingId, quantity: 3, priority: 'high',
  });
});

afterEach(async () => {
  await db.delete(users).where(eq(users.id, alice));
});

const findAlice = (wanters: { user_id: string }[]) => wanters.filter((w) => w.user_id === alice) as any[];

describe('who wants — same printing on two lists', () => {
  it('lists the user once with the printing once, quantities summed', async () => {
    const r = await service.getWhoWantsPrintings([printingId], {}, { skip: 0, limit: 500 });
    if (!r.success) throw new Error(r.error);

    const found = findAlice(r.data.wanters);
    expect(found).toHaveLength(1);
    expect(found[0].wanted_cards).toHaveLength(1);
    expect(found[0].wanted_cards[0]).toMatchObject({ printing_id: printingId, quantity: 5 });
    expect(found[0].total_cards_wanted).toBe(5);
    expect(found[0].unique_printings_wanted).toBe(1);
  });

  it('reports the highest priority across the lists, counted once', async () => {
    const r = await service.getWhoWantsCards([cardId], {}, { skip: 0, limit: 500 });
    if (!r.success) throw new Error(r.error);

    const [a] = findAlice(r.data.wanters);
    expect(a.wanted_cards[0].priority).toBe('high');
    expect(a.high_priority_count).toBe(1);
  });

  it('keeps the notes from the lists that have them', async () => {
    const r = await service.getWhoWantsPrintings([printingId], {}, { skip: 0, limit: 500 });
    if (!r.success) throw new Error(r.error);

    expect(findAlice(r.data.wanters)[0].wanted_cards[0].notes).toBe('for the deck');
  });
});

describe('priority ordering', () => {
  it('ranks urgent above high, medium and low', async () => {
    const { priorityRank, PRIORITIES_BY_RANK } = await import('./wants-rollup');
    expect(PRIORITIES_BY_RANK).toEqual(['urgent', 'high', 'medium', 'low']);
    expect(priorityRank('urgent')).toBeLessThan(priorityRank('high'));
    expect(priorityRank('high')).toBeLessThan(priorityRank('medium'));
    expect(priorityRank('medium')).toBeLessThan(priorityRank('low'));
    expect(priorityRank('nonsense')).toBeGreaterThan(priorityRank('low'));
  });

  it('reports urgent as the highest priority across lists', async () => {
    await db.update(wantsItems).set({ priority: 'urgent' }).where(sql`${wantsItems.userId} = ${alice} AND ${wantsItems.priority} = 'low'`);
    const r = await service.getWhoWantsPrintings([printingId], {}, { skip: 0, limit: 500 });
    if (!r.success) throw new Error(r.error);
    expect(findAlice(r.data.wanters)[0].wanted_cards[0].priority).toBe('urgent');
  });
});
