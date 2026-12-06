/**
 * A user's wants ADDED UP across their wants lists: one row per
 * (user, printing), however many lists the printing sits on.
 *
 * Any query that asks "what does this person want" in order to show it to
 * someone else, or to match it against inventory, reads this instead of
 * `wants_items` directly — otherwise a printing on two lists is counted twice
 * or shown as two cards.
 *
 * - quantity:    summed
 * - priority:    the highest across the lists
 * - notes:       the non-empty notes, oldest first
 * - wantsListId: the list, when the printing is on exactly one; else NULL
 * - id:          a stable representative row id (the oldest copy's)
 * - addedAt / updatedAt: first added / last changed across the lists
 */
import { sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { wantsItems } from '@/lib/postgres/schema';

/** Every value of the `priority` database type. `urgent` is defined but unused. */
export type WantPriority = 'urgent' | 'high' | 'medium' | 'low';

/** Most important first. The ONE ordering of want priorities. */
export const PRIORITIES_BY_RANK: readonly WantPriority[] = ['urgent', 'high', 'medium', 'low'];

/** 0 = most important. Unknown values rank last. */
export function priorityRank(priority: string): number {
  const rank = PRIORITIES_BY_RANK.indexOf(priority as WantPriority);
  return rank === -1 ? PRIORITIES_BY_RANK.length : rank;
}

/** SQL twin of priorityRank, for ORDER BY / min(). */
export function priorityRankSql(column: unknown): SQL<number> {
  return sql<number>`CASE ${column} WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END`;
}

// The computed columns carry unique SQL names (wanted_quantity, …) because an
// outer query refers to them unqualified, where a plain "quantity" would be
// ambiguous next to inventory_items.quantity.
export function wantsRollup(alias = 'wants_rollup') {
  return db
    .select({
      userId: wantsItems.userId,
      printingId: wantsItems.printingId,
      quantity: sql<number>`sum(${wantsItems.quantity})::int`.as('wanted_quantity'),
      priority: sql<WantPriority>`(ARRAY['urgent', 'high', 'medium', 'low'])[1 + min(${priorityRankSql(wantsItems.priority)})]`.as('want_priority'),
      notes: sql<string | null>`string_agg(NULLIF(${wantsItems.notes}, ''), ' / ' ORDER BY ${wantsItems.addedAt})`.as('want_notes'),
      wantsListId: sql<string | null>`CASE WHEN count(*) = 1 THEN min(${wantsItems.wantsListId}) END`.as('want_list_id'),
      id: sql<string>`(array_agg(${wantsItems.id} ORDER BY ${wantsItems.addedAt}, ${wantsItems.id}))[1]`.as('want_row_id'),
      addedAt: sql<Date>`min(${wantsItems.addedAt})`.mapWith(wantsItems.addedAt).as('want_added_at'),
      updatedAt: sql<Date>`max(${wantsItems.updatedAt})`.mapWith(wantsItems.updatedAt).as('want_updated_at'),
    })
    .from(wantsItems)
    .groupBy(wantsItems.userId, wantsItems.printingId)
    .as(alias);
}
