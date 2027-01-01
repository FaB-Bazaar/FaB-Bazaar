import { nanoid } from 'nanoid';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { db, pool } from '@/lib/postgres/db';
import { cardGroupMembers, cardGroupOverrides, cardGroups, users } from '@/lib/postgres/schema';
import { canDeleteCombo, canEditCombo, type ComboActor } from '@/lib/combos/combo-rules';
import { GROUP_MAX_CARDS, isRating, normalizeGroupQuery, validateGroupText, type Rating } from '@/lib/card-groups/group-rules';
import { optQueryToSearchRequest } from '@/lib/search/opt-search-request';
import { PostgresPrintingsService } from '../printings/PostgresPrintingsService';
import type { AsyncResult, Result } from '../../contracts/common';

/**
 * Card groups (migration 0149): a named set of cards defined by a /tags
 * search. The matching cards are stored so "which groups is this card in" is
 * one lookup, and re-run when a group is saved or read after a day.
 *
 * Same permissions as combos: any signed-in user creates, the author or an
 * admin edits, only an admin deletes.
 */

export interface GroupCard {
  cardUniqueId: string;
  name: string;
  pitch: number | null;
  imageUrl: string | null;
  printingId: string | null;
  /** Hand-set for this card in this group; null when nobody rated it. */
  rating: Rating | null;
  note: string | null;
}

export interface CardGroup {
  id: string;
  authorId: string | null;
  authorUsername: string | null;
  name: string;
  description: string | null;
  /** The /tags filters, as that page's URL query string. */
  query: string;
  /** Up to the requested number of members; `total` is all of them. */
  members: GroupCard[];
  total: number;
  /** Cards the search matches that were removed by hand. */
  excludedCards: GroupCard[];
  createdAt: Date;
  updatedAt: Date;
}

/** Runs a group's search: the card ids it matches, in the page's order. */
export type GroupMemberResolver = (query: string) => Promise<string[]>;

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const SEARCH_PAGE = 100;

const fail = (code: string, error: string): Result<never> => ({ success: false, error, code });
const NOT_FOUND = fail('not_found', 'Card group not found');

/** The same search /tags runs for these filters, one row per card, every page. */
export const searchGroupMembers: GroupMemberResolver = async (query) => {
  const request = optQueryToSearchRequest(query);
  if (!request) return [];
  const printings = new PostgresPrintingsService();
  const ids = new Set<string>();
  for (let page = 1; ids.size <= GROUP_MAX_CARDS; page += 1) {
    const result = await printings.searchPrintings(request.filters, {
      ...request.options, groupByCard: true, page, limit: SEARCH_PAGE,
    });
    if (!result.success) throw new Error(result.error);
    for (const row of result.data.printings) ids.add(row.card_unique_id);
    if (page >= result.data.pages || result.data.printings.length === 0) break;
  }
  return [...ids];
};

type GroupRow = typeof cardGroups.$inferSelect & { authorUsername: string | null };

export class PostgresCardGroupService {
  constructor(private readonly resolveMembers: GroupMemberResolver = searchGroupMembers) {}

  async createGroup(input: { authorId: string; name: string; description?: string | null; query: string }): AsyncResult<CardGroup> {
    if (!input.authorId) return fail('invalid', 'A card group needs an author');
    const text = validateGroupText(input);
    if (!text.ok) return fail('invalid', text.error);
    const query = normalizeGroupQuery(String(input.query ?? ''));
    if (!query) return fail('invalid', 'Pick at least one filter for the group');

    try {
      const members = await this.resolveMembers(query);
      const problem = membersProblem(members);
      if (problem) return fail('invalid', problem);

      const id = nanoid(12);
      await db.transaction(async (tx) => {
        await tx.insert(cardGroups).values({ id, authorId: input.authorId, name: text.value.name, description: text.value.description, query });
        await tx.insert(cardGroupMembers).values(members.map((cardUniqueId, position) => ({ groupId: id, cardUniqueId, position })));
      });
      return this.requireGroup(id);
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to create card group' };
    }
  }

  async getGroup(id: string, options: { memberLimit?: number } = {}): AsyncResult<CardGroup | null> {
    try {
      const rows = await this.selectGroups(eq(cardGroups.id, id));
      if (rows.length === 0) return { success: true, data: null };
      await this.refreshIfStale(rows);
      return { success: true, data: (await this.withMembers(rows, options.memberLimit))[0] };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to load card group' };
    }
  }

  /** The groups a card is in: its "similar cards". */
  async listGroupsForCard(cardUniqueId: string, options: { memberLimit?: number } = {}): AsyncResult<CardGroup[]> {
    try {
      const rows = await this.selectGroups(
        sql`EXISTS (SELECT 1 FROM card_group_members m WHERE m.group_id = ${cardGroups.id} AND m.card_unique_id = ${cardUniqueId})
            AND NOT EXISTS (SELECT 1 FROM card_group_overrides o WHERE o.group_id = ${cardGroups.id} AND o.card_unique_id = ${cardUniqueId} AND o.excluded)`,
      );
      await this.refreshIfStale(rows);
      return { success: true, data: await this.withMembers(rows, options.memberLimit) };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to list card groups' };
    }
  }

  async listGroups(options: { memberLimit?: number } = {}): AsyncResult<CardGroup[]> {
    try {
      const rows = await this.selectGroups(sql`true`);
      return { success: true, data: await this.withMembers(rows, options.memberLimit) };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to list card groups' };
    }
  }

  async updateGroup(
    id: string,
    actor: ComboActor,
    input: { name?: string; description?: string | null; query?: string },
  ): AsyncResult<CardGroup> {
    try {
      const rows = await this.selectGroups(eq(cardGroups.id, id));
      const current = rows[0];
      if (!current) return NOT_FOUND;
      if (!canEditCombo(actor, current)) return fail('forbidden', 'Only the author or an admin can edit this card group');

      const text = validateGroupText({
        name: input.name ?? current.name,
        description: input.description === undefined ? current.description : input.description,
      });
      if (!text.ok) return fail('invalid', text.error);

      const query = input.query === undefined ? current.query : normalizeGroupQuery(String(input.query));
      if (!query) return fail('invalid', 'Pick at least one filter for the group');
      const queryChanged = query !== current.query;
      let members: string[] | null = null;
      if (queryChanged) {
        members = await this.resolveMembers(query);
        const problem = membersProblem(members);
        if (problem) return fail('invalid', problem);
      }

      await db.transaction(async (tx) => {
        await tx.update(cardGroups)
          .set({ name: text.value.name, description: text.value.description, query, updatedAt: new Date(), ...(members ? { membersRefreshedAt: new Date() } : {}) })
          .where(eq(cardGroups.id, id));
        if (members) {
          await tx.delete(cardGroupMembers).where(eq(cardGroupMembers.groupId, id));
          await tx.insert(cardGroupMembers).values(members.map((cardUniqueId, position) => ({ groupId: id, cardUniqueId, position })));
        }
      });
      return this.requireGroup(id);
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to update card group' };
    }
  }

  /**
   * A hand edit to one card in a group: remove it (or put it back), and/or
   * rate it with a note. Only fields given are changed; an edit that leaves
   * nothing set clears the row.
   */
  async setCardOverride(
    id: string,
    actor: ComboActor,
    cardUniqueId: string,
    input: { excluded?: boolean; rating?: Rating | null; note?: string | null },
  ): AsyncResult<CardGroup> {
    try {
      const rows = await this.selectGroups(eq(cardGroups.id, id));
      const current = rows[0];
      if (!current) return NOT_FOUND;
      if (!canEditCombo(actor, current)) return fail('forbidden', 'Only the author or an admin can edit this card group');
      if (input.rating != null && !isRating(input.rating)) return fail('invalid', 'Rating must be great, fine or playable');
      if (input.note != null && (typeof input.note !== 'string' || input.note.length > 300)) {
        return fail('invalid', 'A note must be text, 300 characters at most');
      }

      const member = await db
        .select({ id: cardGroupMembers.cardUniqueId })
        .from(cardGroupMembers)
        .where(and(eq(cardGroupMembers.groupId, id), eq(cardGroupMembers.cardUniqueId, cardUniqueId)))
        .limit(1);
      if (member.length === 0) return fail('invalid', 'That card is not in this group');

      const key = and(eq(cardGroupOverrides.groupId, id), eq(cardGroupOverrides.cardUniqueId, cardUniqueId));
      const [existing] = await db.select().from(cardGroupOverrides).where(key).limit(1);
      const next = {
        excluded: input.excluded ?? existing?.excluded ?? false,
        rating: input.rating === undefined ? existing?.rating ?? null : input.rating,
        note: input.note === undefined ? existing?.note ?? null : input.note?.trim() || null,
      };
      if (!next.excluded && !next.rating && !next.note) {
        await db.delete(cardGroupOverrides).where(key);
      } else {
        await db.insert(cardGroupOverrides)
          .values({ groupId: id, cardUniqueId, ...next })
          .onConflictDoUpdate({ target: [cardGroupOverrides.groupId, cardGroupOverrides.cardUniqueId], set: next });
      }
      await db.update(cardGroups).set({ updatedAt: new Date() }).where(eq(cardGroups.id, id));
      return this.requireGroup(id);
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to edit card group' };
    }
  }

  /** Admin only, like combos. */
  async deleteGroup(id: string, actor: ComboActor): AsyncResult<boolean> {
    if (!canDeleteCombo(actor)) return fail('forbidden', 'Only an admin can delete a card group');
    try {
      const deleted = await db.delete(cardGroups).where(eq(cardGroups.id, id)).returning({ id: cardGroups.id });
      if (deleted.length === 0) return NOT_FOUND;
      return { success: true, data: true };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to delete card group' };
    }
  }

  private async requireGroup(id: string): AsyncResult<CardGroup> {
    const rows = await this.selectGroups(eq(cardGroups.id, id));
    if (rows.length === 0) return NOT_FOUND;
    return { success: true, data: (await this.withMembers(rows))[0] };
  }

  private selectGroups(where: SQL): Promise<GroupRow[]> {
    return db
      .select({
        id: cardGroups.id, authorId: cardGroups.authorId, name: cardGroups.name,
        description: cardGroups.description, query: cardGroups.query,
        membersRefreshedAt: cardGroups.membersRefreshedAt,
        createdAt: cardGroups.createdAt, updatedAt: cardGroups.updatedAt,
        authorUsername: users.username,
      })
      .from(cardGroups)
      .leftJoin(users, eq(users.id, cardGroups.authorId))
      .where(where)
      .orderBy(desc(cardGroups.createdAt), desc(cardGroups.id));
  }

  /**
   * Re-run the search of groups not refreshed for a day, so cards from a new
   * set join without anyone editing the group. A failed or empty re-run keeps
   * the members already stored: a search hiccup must not empty a group.
   */
  private async refreshIfStale(rows: GroupRow[]): Promise<void> {
    const cutoff = Date.now() - STALE_AFTER_MS;
    for (const row of rows) {
      if (new Date(row.membersRefreshedAt).getTime() > cutoff) continue;
      try {
        const members = await this.resolveMembers(row.query);
        if (membersProblem(members)) continue;
        await db.transaction(async (tx) => {
          await tx.delete(cardGroupMembers).where(eq(cardGroupMembers.groupId, row.id));
          await tx.insert(cardGroupMembers).values(members.map((cardUniqueId, position) => ({ groupId: row.id, cardUniqueId, position })));
          await tx.update(cardGroups).set({ membersRefreshedAt: new Date() }).where(eq(cardGroups.id, row.id));
        });
      } catch (error) {
        console.error(`[CardGroups] refresh of ${row.id} failed:`, error);
      }
    }
  }

  private async withMembers(rows: GroupRow[], memberLimit?: number): Promise<CardGroup[]> {
    if (rows.length === 0) return [];
    const { rows: memberRows } = await pool.query<{
      group_id: string; card_unique_id: string; display_name: string; pitch: number | null;
      image_url: string | null; printing_id: string | null;
      excluded: boolean | null; rating: Rating | null; note: string | null;
    }>(
      `SELECT m.group_id, m.card_unique_id, c.display_name, c.pitch, p.image_url, p.printing_id,
              o.excluded, o.rating, o.note
         FROM card_group_members m
         JOIN cards c ON c.card_unique_id = m.card_unique_id
         LEFT JOIN card_group_overrides o ON o.group_id = m.group_id AND o.card_unique_id = m.card_unique_id
         LEFT JOIN LATERAL (
           SELECT p.image_url, p.printing_id
             FROM printings p
            WHERE p.card_unique_id = m.card_unique_id
            ORDER BY (p.image_url IS NOT NULL) DESC, (p.language = 'en') DESC,
                     p.set ASC NULLS LAST, p.edition ASC NULLS LAST
            LIMIT 1
         ) p ON true
        WHERE m.group_id = ANY($1)
        ORDER BY m.group_id, m.position, m.card_unique_id`,
      [rows.map((r) => r.id)],
    );
    const byGroup = new Map<string, GroupCard[]>();
    const removedByGroup = new Map<string, GroupCard[]>();
    for (const r of memberRows) {
      const target = r.excluded ? removedByGroup : byGroup;
      const list = target.get(r.group_id) ?? [];
      list.push({
        cardUniqueId: r.card_unique_id, name: r.display_name, pitch: r.pitch, imageUrl: r.image_url,
        printingId: r.printing_id, rating: r.rating ?? null, note: r.note ?? null,
      });
      target.set(r.group_id, list);
    }
    return rows.map((row) => {
      const all = byGroup.get(row.id) ?? [];
      return {
        id: row.id,
        authorId: row.authorId,
        authorUsername: row.authorUsername,
        name: row.name,
        description: row.description,
        query: row.query,
        members: memberLimit === undefined ? all : all.slice(0, Math.max(memberLimit, 0)),
        total: all.length,
        excludedCards: removedByGroup.get(row.id) ?? [],
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    });
  }
}

function membersProblem(members: string[]): string | null {
  if (members.length === 0) return 'No cards match those filters';
  if (members.length > GROUP_MAX_CARDS) {
    return `Those filters match too many cards for a group (${GROUP_MAX_CARDS} at most). Narrow them down.`;
  }
  return null;
}
