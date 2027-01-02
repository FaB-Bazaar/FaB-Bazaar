import { nanoid } from 'nanoid';
import { and, asc, count, eq } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { tierLists } from '@/lib/postgres/schema';
import { cleanTierList, type Tier, type TierListFormat } from '@/lib/tier-lists/tier-list';
import type { AsyncResult, Result } from '../../contracts/common';

/**
 * Tier lists (migration 0151): a player's own named rankings of heroes, which
 * the My Results page compares their record against. Private — every method
 * takes the owner, and another player's list reads as not found.
 *
 * All input goes through cleanTierList (lib/tier-lists/tier-list.ts): hero
 * names become Talishar ids, and a list with a hero that cannot be placed is
 * refused whole, with every problem named.
 */

export interface TierList {
  id: string;
  name: string;
  format: TierListFormat;
  tiers: Tier[];
  createdAt: Date;
  updatedAt: Date;
}

export interface TierListPatch { name?: unknown; format?: unknown; tiers?: unknown }

export const MAX_TIER_LISTS_PER_USER = 20;

const fail = (code: string, error: string): Result<never> => ({ success: false, error, code });
const NOT_FOUND = fail('not_found', 'Tier list not found');

type Row = typeof tierLists.$inferSelect;

const toTierList = (row: Row): TierList => ({
  id: row.id,
  name: row.name,
  format: row.format as TierListFormat,
  tiers: row.tiers as Tier[],
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export class PostgresTierListService {
  /** The player's lists, oldest first (the order of their tabs). */
  async listTierLists(userId: string): AsyncResult<TierList[]> {
    const rows = await db.select().from(tierLists)
      .where(eq(tierLists.userId, userId))
      .orderBy(asc(tierLists.createdAt), asc(tierLists.id));
    return { success: true, data: rows.map(toTierList) };
  }

  async getTierList(userId: string, id: string): AsyncResult<TierList> {
    const [row] = await db.select().from(tierLists)
      .where(and(eq(tierLists.id, id), eq(tierLists.userId, userId)));
    return row ? { success: true, data: toTierList(row) } : NOT_FOUND;
  }

  async createTierList(userId: string, input: unknown): AsyncResult<TierList> {
    const cleaned = cleanTierList(input);
    if (!cleaned.ok) return fail('invalid', cleaned.problems.join(' '));

    const [{ total }] = await db.select({ total: count() }).from(tierLists).where(eq(tierLists.userId, userId));
    if (total >= MAX_TIER_LISTS_PER_USER) {
      return fail('limit', `You can keep at most ${MAX_TIER_LISTS_PER_USER} tier lists. Delete one first.`);
    }

    const [row] = await db.insert(tierLists)
      .values({ id: nanoid(), userId, ...cleaned.value })
      .returning();
    return { success: true, data: toTierList(row) };
  }

  /** Change the name, format and/or tiers. Tiers are replaced whole; anything left out stays. */
  async updateTierList(userId: string, id: string, patch: TierListPatch): AsyncResult<TierList> {
    const current = await this.getTierList(userId, id);
    if (!current.success) return current;

    const cleaned = cleanTierList({
      name: patch.name ?? current.data.name,
      format: patch.format ?? current.data.format,
      tiers: patch.tiers ?? current.data.tiers,
    });
    if (!cleaned.ok) return fail('invalid', cleaned.problems.join(' '));

    const [row] = await db.update(tierLists)
      .set({ ...cleaned.value, updatedAt: new Date() })
      .where(and(eq(tierLists.id, id), eq(tierLists.userId, userId)))
      .returning();
    return row ? { success: true, data: toTierList(row) } : NOT_FOUND;
  }

  async deleteTierList(userId: string, id: string): AsyncResult<{ id: string }> {
    const deleted = await db.delete(tierLists)
      .where(and(eq(tierLists.id, id), eq(tierLists.userId, userId)))
      .returning({ id: tierLists.id });
    return deleted.length > 0 ? { success: true, data: { id } } : NOT_FOUND;
  }
}
