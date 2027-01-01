import { nanoid } from 'nanoid';
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db, pool } from '@/lib/postgres/db';
import { cards, comboCards, combos, users } from '@/lib/postgres/schema';
import type { FrozenComboTurn } from '@/lib/articles/combo-turn-snapshot';
import type { ComboCardInfo, ComboPrintingChoices, ComboStepCards } from '@/lib/articles/combo-turn';
import {
  canDeleteCombo,
  canEditCombo,
  comboLoggedCardIds,
  validateComboText,
  type ComboActor,
} from '@/lib/combos/combo-rules';
import { talisharLookupCandidates } from '@/lib/talishar/cardId';
import type { AsyncResult, Result } from '../../contracts/common';

/**
 * The combo library (migration 0148). A combo is one turn of a recorded game,
 * saved once and filed under the cards played in it.
 *
 * Who may do what is decided here as well as in the routes: any signed-in
 * user creates, the author or an admin edits, only an admin deletes.
 * The caller builds the snapshot from the author's own game; this service
 * never reads a game.
 */

export interface ComboCard {
  cardUniqueId: string;
  name: string;
  pitch: number | null;
  imageUrl: string | null;
  /** The printing the image comes from; links to the card page. */
  printingId: string | null;
  isKey: boolean;
}

export interface Combo {
  id: string;
  authorId: string | null;
  authorUsername: string | null;
  title: string;
  description: string | null;
  heroId: string | null;
  opponentHeroId: string | null;
  snapshot: FrozenComboTurn;
  captions: string[];
  printings: ComboPrintingChoices | null;
  stepCards: ComboStepCards | null;
  /** The synergy this turn is an example of, if it was attached to one. */
  synergyId: string | null;
  cards: ComboCard[];
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateComboInput {
  authorId: string;
  title: string;
  description?: string | null;
  snapshot: FrozenComboTurn;
  captions?: string[];
  printings?: ComboPrintingChoices | null;
  stepCards?: ComboStepCards | null;
  /** The game and turn the snapshot came from; saving the same pair again returns the first combo. */
  sourceResultId?: string | null;
  sourceTurn?: number | null;
}

export interface ListCombosFilter {
  cardUniqueId?: string;
  /** With cardUniqueId: only combos where that card is marked key. */
  keyOnly?: boolean;
  heroId?: string;
  authorId?: string;
  /** Words in the title, or in the name of a card the combo is filed under. */
  q?: string;
  limit?: number;
  offset?: number;
}

export interface UpdateComboInput {
  title?: string;
  description?: string | null;
  captions?: string[];
}

const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 100;
const MAX_CARDS = 60;

const fail = (code: string, error: string): Result<never> => ({ success: false, error, code });
const NOT_FOUND = fail('not_found', 'Combo not found');

type ComboRow = typeof combos.$inferSelect & { authorUsername: string | null };

export class PostgresComboService {
  async createCombo(input: CreateComboInput): AsyncResult<Combo> {
    if (!input.authorId) return fail('invalid', 'A combo needs an author');
    const steps = input.snapshot?.steps;
    if (!Array.isArray(steps) || steps.length === 0) {
      return fail('invalid', 'A combo needs a turn with at least one step');
    }
    const text = validateComboText(input, steps.length);
    if (!text.ok) return fail('invalid', text.error);

    try {
      const hasSource = Boolean(input.sourceResultId) && typeof input.sourceTurn === 'number';
      if (hasSource) {
        const existing = await this.findBySource(input.authorId, input.sourceResultId!, input.sourceTurn!);
        if (existing) return this.requireCombo(existing);
      }

      const cardIds = await this.resolveLoggedCards(comboLoggedCardIds(input.snapshot));
      const id = nanoid(12);
      await db.transaction(async (tx) => {
        await tx.insert(combos).values({
          id,
          authorId: input.authorId,
          title: text.value.title,
          description: text.value.description,
          heroId: input.snapshot.hero?.cardId || null,
          opponentHeroId: input.snapshot.opponent?.cardId || null,
          snapshot: input.snapshot,
          captions: text.value.captions ?? [],
          printings: input.printings ?? null,
          stepCards: input.stepCards ?? null,
          sourceResultId: hasSource ? input.sourceResultId! : null,
          sourceTurn: hasSource ? input.sourceTurn! : null,
        });
        if (cardIds.length) {
          await tx.insert(comboCards).values(
            cardIds.map((cardUniqueId, position) => ({ comboId: id, cardUniqueId, isKey: false, position })),
          );
        }
      });
      return this.requireCombo(id);
    } catch (error: any) {
      // Two saves of the same game turn at once: the unique index stopped the second.
      if (error?.code === '23505' && input.sourceResultId && typeof input.sourceTurn === 'number') {
        const existing = await this.findBySource(input.authorId, input.sourceResultId, input.sourceTurn);
        if (existing) return this.requireCombo(existing);
      }
      return { success: false, error: error.message || 'Failed to create combo' };
    }
  }

  async getCombo(id: string): AsyncResult<Combo | null> {
    try {
      const rows = await this.selectCombos(eq(combos.id, id));
      if (rows.length === 0) return { success: true, data: null };
      const cardsByCombo = await this.loadCards([id]);
      return { success: true, data: toCombo(rows[0], cardsByCombo.get(id) ?? []) };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to load combo' };
    }
  }

  async listCombos(filter: ListCombosFilter = {}): AsyncResult<{ items: Combo[]; total: number }> {
    try {
      const conditions: SQL[] = [];
      if (filter.heroId) conditions.push(eq(combos.heroId, filter.heroId));
      if (filter.authorId) conditions.push(eq(combos.authorId, filter.authorId));
      if (filter.cardUniqueId) {
        const keyClause = filter.keyOnly ? sql` AND cc.is_key` : sql``;
        conditions.push(sql`EXISTS (
          SELECT 1 FROM combo_cards cc
          WHERE cc.combo_id = ${combos.id} AND cc.card_unique_id = ${filter.cardUniqueId}${keyClause}
        )`);
      }
      const q = filter.q?.trim();
      if (q) {
        // The search text is matched literally: % and _ are not wildcards here.
        const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
        conditions.push(sql`(
          ${combos.title} ILIKE ${pattern}
          OR EXISTS (
            SELECT 1 FROM combo_cards cc JOIN cards c ON c.card_unique_id = cc.card_unique_id
            WHERE cc.combo_id = ${combos.id} AND c.display_name ILIKE ${pattern}
          )
        )`);
      }
      const where = conditions.length ? and(...conditions) : undefined;

      const limit = Math.min(Math.max(Math.trunc(filter.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT);
      const offset = Math.max(Math.trunc(filter.offset ?? 0) || 0, 0);

      const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(combos).where(where);
      const rows = await this.selectCombos(where, limit, offset);
      const cardsByCombo = await this.loadCards(rows.map((r) => r.id));
      return {
        success: true,
        data: { items: rows.map((r) => toCombo(r, cardsByCombo.get(r.id) ?? [])), total },
      };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to list combos' };
    }
  }

  /** How many combos each of these cards is filed under; cards with none are left out. */
  async countCombosByCard(cardUniqueIds: string[]): AsyncResult<Record<string, number>> {
    const ids = [...new Set(cardUniqueIds.filter(Boolean))];
    if (ids.length === 0) return { success: true, data: {} };
    try {
      const rows = await db
        .select({ id: comboCards.cardUniqueId, total: sql<number>`count(*)::int` })
        .from(comboCards)
        .where(inArray(comboCards.cardUniqueId, ids))
        .groupBy(comboCards.cardUniqueId);
      return { success: true, data: Object.fromEntries(rows.map((r) => [r.id, r.total])) };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to count combos' };
    }
  }

  async updateCombo(id: string, actor: ComboActor, input: UpdateComboInput): AsyncResult<Combo> {
    try {
      const current = await this.getCombo(id);
      if (!current.success) return current;
      if (!current.data) return NOT_FOUND;
      if (!canEditCombo(actor, current.data)) return fail('forbidden', 'Only the author or an admin can edit this combo');

      const text = validateComboText(
        {
          title: input.title ?? current.data.title,
          description: input.description === undefined ? current.data.description : input.description,
          captions: input.captions ?? current.data.captions,
        },
        current.data.snapshot.steps.length,
      );
      if (!text.ok) return fail('invalid', text.error);

      await db
        .update(combos)
        .set({
          title: text.value.title,
          description: text.value.description,
          captions: text.value.captions ?? [],
          updatedAt: new Date(),
        })
        .where(eq(combos.id, id));
      return this.requireCombo(id);
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to update combo' };
    }
  }

  /** Replace the cards a combo is filed under (order kept). */
  async setComboCards(
    id: string,
    actor: ComboActor,
    list: Array<{ cardUniqueId: string; isKey?: boolean }>,
  ): AsyncResult<Combo> {
    try {
      const current = await this.getCombo(id);
      if (!current.success) return current;
      if (!current.data) return NOT_FOUND;
      if (!canEditCombo(actor, current.data)) return fail('forbidden', 'Only the author or an admin can edit this combo');

      if (!Array.isArray(list) || list.some((c) => !c || typeof c.cardUniqueId !== 'string' || !c.cardUniqueId)) {
        return fail('invalid', 'Each card needs a cardUniqueId');
      }
      if (list.length > MAX_CARDS) return fail('invalid', `A combo can list ${MAX_CARDS} cards at most`);
      const unique = new Map(list.map((c) => [c.cardUniqueId, c.isKey === true]));
      const ids = [...unique.keys()];
      if (ids.length) {
        const found = await db.select({ id: cards.cardUniqueId }).from(cards).where(inArray(cards.cardUniqueId, ids));
        const known = new Set(found.map((r) => r.id));
        const missing = ids.filter((cardId) => !known.has(cardId));
        if (missing.length) return fail('invalid', `Unknown card: ${missing.join(', ')}`);
      }

      await db.transaction(async (tx) => {
        await tx.delete(comboCards).where(eq(comboCards.comboId, id));
        if (ids.length) {
          await tx.insert(comboCards).values(
            ids.map((cardUniqueId, position) => ({ comboId: id, cardUniqueId, isKey: unique.get(cardUniqueId)!, position })),
          );
        }
        await tx.update(combos).set({ updatedAt: new Date() }).where(eq(combos.id, id));
      });
      return this.requireCombo(id);
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to update combo cards' };
    }
  }

  /** Admin only: authors edit their combos, they do not remove them. */
  async deleteCombo(id: string, actor: ComboActor): AsyncResult<boolean> {
    if (!canDeleteCombo(actor)) return fail('forbidden', 'Only an admin can delete a combo');
    try {
      const deleted = await db.delete(combos).where(eq(combos.id, id)).returning({ id: combos.id });
      if (deleted.length === 0) return NOT_FOUND;
      return { success: true, data: true };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to delete combo' };
    }
  }

  private async requireCombo(id: string): AsyncResult<Combo> {
    const result = await this.getCombo(id);
    if (!result.success) return result;
    if (!result.data) return NOT_FOUND;
    return { success: true, data: result.data };
  }

  private async findBySource(authorId: string, resultId: string, turn: number): Promise<string | null> {
    const rows = await db
      .select({ id: combos.id })
      .from(combos)
      .where(and(eq(combos.authorId, authorId), eq(combos.sourceResultId, resultId), eq(combos.sourceTurn, turn)))
      .limit(1);
    return rows[0]?.id ?? null;
  }

  private selectCombos(where: SQL | undefined, limit?: number, offset?: number): Promise<ComboRow[]> {
    const query = db
      .select({
        id: combos.id,
        authorId: combos.authorId,
        title: combos.title,
        description: combos.description,
        heroId: combos.heroId,
        opponentHeroId: combos.opponentHeroId,
        snapshot: combos.snapshot,
        captions: combos.captions,
        printings: combos.printings,
        stepCards: combos.stepCards,
        sourceResultId: combos.sourceResultId,
        sourceTurn: combos.sourceTurn,
        synergyId: combos.synergyId,
        createdAt: combos.createdAt,
        updatedAt: combos.updatedAt,
        authorUsername: users.username,
      })
      .from(combos)
      .leftJoin(users, eq(users.id, combos.authorId))
      .where(where)
      .orderBy(desc(combos.createdAt), desc(combos.id))
      .$dynamic();
    if (limit !== undefined) query.limit(limit);
    if (offset) query.offset(offset);
    return query;
  }

  /**
   * Game-log ids → our card ids, in the order given. A log id can carry more
   * than the card (see talisharLookupCandidates); the first candidate that
   * names a card wins, and an id that names none is skipped.
   */
  private async resolveLoggedCards(loggedIds: string[]): Promise<string[]> {
    if (loggedIds.length === 0) return [];
    const candidates = loggedIds.map((id) => talisharLookupCandidates(id));
    const rows = await db
      .select({ id: cards.cardUniqueId, talishar: cards.talisharCardId })
      .from(cards)
      .where(inArray(cards.talisharCardId, [...new Set(candidates.flat())]));
    const byTalishar = new Map(rows.map((r) => [r.talishar!, r.id]));
    const out = new Set<string>();
    for (const list of candidates) {
      const hit = list.find((candidate) => byTalishar.has(candidate));
      if (hit) out.add(byTalishar.get(hit)!);
    }
    return [...out].slice(0, MAX_CARDS);
  }

  /**
   * Card info for every game-log id a snapshot needs (`comboTurnCardIds`),
   * keyed by the id as logged. Ids that name no card are left out.
   */
  async lookupLoggedCards(loggedIds: string[]): Promise<Record<string, ComboCardInfo>> {
    const inputs = [...new Set(loggedIds.filter((id) => typeof id === 'string' && id))].slice(0, 500);
    if (inputs.length === 0) return {};
    const candidates = new Map(inputs.map((id) => [id, talisharLookupCandidates(id)]));
    const { rows } = await pool.query<{
      talishar_card_id: string; display_name: string; pitch: number | null; types: string[] | null; image_url: string | null;
    }>(
      `SELECT DISTINCT ON (c.card_unique_id)
              c.talishar_card_id, c.display_name, c.pitch, c.types, p.image_url
         FROM cards c
         LEFT JOIN printings p ON p.card_unique_id = c.card_unique_id
        WHERE c.talishar_card_id = ANY($1)
        ORDER BY c.card_unique_id, (p.image_url IS NOT NULL) DESC, (p.language = 'en') DESC,
                 p.set ASC NULLS LAST, p.edition ASC NULLS LAST`,
      [[...new Set([...candidates.values()].flat())]],
    );
    const byTalishar = new Map(rows.map((r) => [r.talishar_card_id, r]));
    const out: Record<string, ComboCardInfo> = {};
    for (const [input, list] of candidates) {
      const hit = list.map((candidate) => byTalishar.get(candidate)).find(Boolean);
      if (hit) out[input] = { name: hit.display_name, imageUrl: hit.image_url, pitch: hit.pitch, types: hit.types ?? [] };
    }
    return out;
  }

  /** Cards per combo with one printing each for the image: has-image, then English, first. */
  private async loadCards(comboIds: string[]): Promise<Map<string, ComboCard[]>> {
    const out = new Map<string, ComboCard[]>();
    if (comboIds.length === 0) return out;
    const { rows } = await pool.query<{
      combo_id: string; card_unique_id: string; display_name: string; pitch: number | null;
      image_url: string | null; printing_id: string | null; is_key: boolean;
    }>(
      `SELECT cc.combo_id, cc.card_unique_id, cc.is_key, c.display_name, c.pitch, p.image_url, p.printing_id
         FROM combo_cards cc
         JOIN cards c ON c.card_unique_id = cc.card_unique_id
         LEFT JOIN LATERAL (
           SELECT p.image_url, p.printing_id
             FROM printings p
            WHERE p.card_unique_id = cc.card_unique_id
            ORDER BY (p.image_url IS NOT NULL) DESC, (p.language = 'en') DESC,
                     p.set ASC NULLS LAST, p.edition ASC NULLS LAST
            LIMIT 1
         ) p ON true
        WHERE cc.combo_id = ANY($1)
        ORDER BY cc.combo_id, cc.position, cc.card_unique_id`,
      [comboIds],
    );
    for (const r of rows) {
      const list = out.get(r.combo_id) ?? [];
      list.push({
        cardUniqueId: r.card_unique_id,
        name: r.display_name,
        pitch: r.pitch,
        imageUrl: r.image_url,
        printingId: r.printing_id,
        isKey: r.is_key,
      });
      out.set(r.combo_id, list);
    }
    return out;
  }
}

function toCombo(row: ComboRow, comboCardList: ComboCard[]): Combo {
  return {
    id: row.id,
    authorId: row.authorId,
    authorUsername: row.authorUsername,
    title: row.title,
    description: row.description,
    heroId: row.heroId,
    opponentHeroId: row.opponentHeroId,
    snapshot: row.snapshot as FrozenComboTurn,
    captions: (row.captions as string[]) ?? [],
    printings: (row.printings as ComboPrintingChoices | null) ?? null,
    stepCards: (row.stepCards as ComboStepCards | null) ?? null,
    synergyId: row.synergyId ?? null,
    cards: comboCardList,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
