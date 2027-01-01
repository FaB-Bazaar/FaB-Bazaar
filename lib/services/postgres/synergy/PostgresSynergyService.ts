import { nanoid } from 'nanoid';
import { desc, eq, inArray } from 'drizzle-orm';
import { db, pool } from '@/lib/postgres/db';
import { cardGroups, cards, combos, synergies, synergyIngredients, users } from '@/lib/postgres/schema';
import { canDeleteCombo, canEditCombo, type ComboActor } from '@/lib/combos/combo-rules';
import { isRating, type Rating } from '@/lib/card-groups/group-rules';
import { PostgresCardGroupService, type GroupCard } from '../card-groups/PostgresCardGroupService';
import type { AsyncResult, Result } from '../../contracts/common';

/**
 * Synergies (migration 0150): "this card works with those". A key card and
 * rated ingredients, each one card or one card group, plus recorded game
 * turns (combos) attached as examples.
 *
 * Same permissions as combos and groups: any signed-in user creates, the
 * author or an admin edits, only an admin deletes.
 */

export type SynergyCard = Pick<GroupCard, 'cardUniqueId' | 'name' | 'pitch' | 'imageUrl' | 'printingId'>;

export interface SynergyIngredient {
  id: string;
  kind: 'card' | 'group';
  rating: Rating;
  reason: string | null;
  card: SynergyCard | null;
  group: GroupSummary | null;
}

export interface GroupSummary { id: string; name: string; description: string | null; query: string; total: number; members: GroupCard[] }

export interface Synergy {
  id: string;
  authorId: string | null;
  authorUsername: string | null;
  /** The key is one card, or a card group when the synergy is true of a whole kind of card. Exactly one is set. */
  keyCard: SynergyCard | null;
  keyGroup: GroupSummary | null;
  title: string;
  /** Why it works. */
  reason: string | null;
  /** What it needs to work, e.g. "3 boosts before it". */
  requirement: string | null;
  ingredients: SynergyIngredient[];
  /** Recorded game turns showing it. */
  examples: Array<{ id: string; title: string }>;
  createdAt: Date;
  updatedAt: Date;
}

/** A synergy as seen from one of its ingredient cards. */
export interface SynergyForIngredient {
  synergy: Synergy;
  /** The card's own rating in the group when it has one, else the ingredient's. */
  rating: Rating;
  reason: string | null;
  /** The group the card comes in through; null when it is named directly. */
  viaGroup: { id: string; name: string } | null;
  /** A hand-written note on this card inside that group. */
  cardNote: string | null;
}

export interface IngredientInput {
  cardUniqueId?: string | null;
  groupId?: string | null;
  rating?: string;
  reason?: string | null;
}

export interface SynergyInput {
  title?: string;
  reason?: string | null;
  requirement?: string | null;
  ingredients?: IngredientInput[];
}

export const SYNERGY_TITLE_MAX = 120;
const TEXT_MAX = 1000;
const MAX_INGREDIENTS = 30;
const GROUP_MEMBERS_SHOWN = 12;

const fail = (code: string, error: string): Result<never> => ({ success: false, error, code });
const NOT_FOUND = fail('not_found', 'Synergy not found');

const cleanText = (value: unknown): string | null => (typeof value === 'string' ? value.trim() || null : null);

type CleanIngredient = { cardUniqueId: string | null; groupId: string | null; rating: Rating; reason: string | null };

export class PostgresSynergyService {
  constructor(private readonly groups: PostgresCardGroupService = new PostgresCardGroupService()) {}

  async createSynergy(input: SynergyInput & { authorId: string; keyCardUniqueId?: string | null; keyGroupId?: string | null }): AsyncResult<Synergy> {
    if (!input.authorId) return fail('invalid', 'A synergy needs an author');
    const title = cleanText(input.title);
    if (!title) return fail('invalid', 'A synergy needs a title');
    if (title.length > SYNERGY_TITLE_MAX) return fail('invalid', `Title is too long (${SYNERGY_TITLE_MAX} characters at most)`);
    const tooLong = [input.reason, input.requirement].some((t) => typeof t === 'string' && t.length > TEXT_MAX);
    if (tooLong) return fail('invalid', `Text is too long (${TEXT_MAX} characters at most)`);

    try {
      const keyCardUniqueId = input.keyCardUniqueId || null;
      const keyGroupId = input.keyGroupId || null;
      if (Boolean(keyCardUniqueId) === Boolean(keyGroupId)) return fail('invalid', 'A synergy is about one card or one card group');
      if (keyCardUniqueId) {
        const key = await db.select({ id: cards.cardUniqueId }).from(cards).where(eq(cards.cardUniqueId, keyCardUniqueId)).limit(1);
        if (key.length === 0) return fail('invalid', 'Unknown key card');
      } else {
        const key = await db.select({ id: cardGroups.id }).from(cardGroups).where(eq(cardGroups.id, keyGroupId!)).limit(1);
        if (key.length === 0) return fail('invalid', 'Unknown key card group');
      }
      const checked = await this.checkIngredients(input.ingredients ?? [], { cardUniqueId: keyCardUniqueId, groupId: keyGroupId });
      if (!checked.ok) return fail('invalid', checked.error);

      const id = nanoid(12);
      await db.transaction(async (tx) => {
        await tx.insert(synergies).values({
          id, authorId: input.authorId, keyCardUniqueId, keyGroupId, title,
          reason: cleanText(input.reason), requirement: cleanText(input.requirement),
        });
        if (checked.value.length) {
          await tx.insert(synergyIngredients).values(checked.value.map((ing, position) => ({ id: nanoid(12), synergyId: id, ...ing, position })));
        }
      });
      return this.requireSynergy(id);
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to create synergy' };
    }
  }

  async getSynergy(id: string): AsyncResult<Synergy | null> {
    try {
      const [synergy] = await this.load([id]);
      return { success: true, data: synergy ?? null };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to load synergy' };
    }
  }

  /** Everything a card's panel shows: synergies it is the key of, and ones it is an ingredient in. */
  async listForCard(cardUniqueId: string): AsyncResult<{ asKey: Synergy[]; asIngredient: SynergyForIngredient[] }> {
    try {
      // Its own synergies: it is the key card, or a member (not removed by hand) of the key group.
      const { rows: keyRows } = await pool.query<{ id: string }>(
        `SELECT s.id
           FROM synergies s
          WHERE s.key_card_unique_id = $1
             OR EXISTS (
               SELECT 1 FROM card_group_members m
                 LEFT JOIN card_group_overrides o ON o.group_id = m.group_id AND o.card_unique_id = m.card_unique_id
                WHERE m.group_id = s.key_group_id AND m.card_unique_id = $1 AND COALESCE(o.excluded, false) = false
             )
          ORDER BY s.created_at DESC, s.id DESC`,
        [cardUniqueId],
      );
      const ownIds = new Set(keyRows.map((r) => r.id));

      // Through a group: the card is a member the search matched and nobody removed by hand.
      const { rows: viaRows } = await pool.query<{
        synergy_id: string; rating: Rating; reason: string | null;
        group_id: string | null; group_name: string | null; card_rating: Rating | null; card_note: string | null;
      }>(
        `SELECT i.synergy_id, i.rating, i.reason, NULL AS group_id, NULL AS group_name, NULL AS card_rating, NULL AS card_note, i.position
           FROM synergy_ingredients i
          WHERE i.card_unique_id = $1
         UNION ALL
         SELECT i.synergy_id, i.rating, i.reason, g.id, g.name, o.rating, o.note, i.position
           FROM synergy_ingredients i
           JOIN card_groups g ON g.id = i.group_id
           JOIN card_group_members m ON m.group_id = g.id AND m.card_unique_id = $1
           LEFT JOIN card_group_overrides o ON o.group_id = g.id AND o.card_unique_id = $1
          WHERE COALESCE(o.excluded, false) = false
          ORDER BY position`,
        [cardUniqueId],
      );

      const all = await this.load([...new Set([...keyRows.map((r) => r.id), ...viaRows.map((r) => r.synergy_id)])]);
      const byId = new Map(all.map((s) => [s.id, s]));
      const seen = new Set<string>();
      const asIngredient: SynergyForIngredient[] = [];
      for (const row of viaRows) {
        const synergy = byId.get(row.synergy_id);
        // One entry per synergy; a card that is (part of) the key is listed under asKey only.
        if (!synergy || seen.has(row.synergy_id) || ownIds.has(row.synergy_id)) continue;
        seen.add(row.synergy_id);
        asIngredient.push({
          synergy,
          rating: row.card_rating ?? row.rating,
          reason: row.reason,
          viaGroup: row.group_id ? { id: row.group_id, name: row.group_name! } : null,
          cardNote: row.card_note,
        });
      }
      return {
        success: true,
        data: { asKey: keyRows.map((r) => byId.get(r.id)).filter((s): s is Synergy => Boolean(s)), asIngredient },
      };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to list synergies' };
    }
  }

  async updateSynergy(id: string, actor: ComboActor, input: SynergyInput): AsyncResult<Synergy> {
    try {
      const [current] = await this.load([id]);
      if (!current) return NOT_FOUND;
      if (!canEditCombo(actor, current)) return fail('forbidden', 'Only the author or an admin can edit this synergy');

      const title = input.title === undefined ? current.title : cleanText(input.title);
      if (!title) return fail('invalid', 'A synergy needs a title');
      if (title.length > SYNERGY_TITLE_MAX) return fail('invalid', `Title is too long (${SYNERGY_TITLE_MAX} characters at most)`);
      const tooLong = [input.reason, input.requirement].some((t) => typeof t === 'string' && t.length > TEXT_MAX);
      if (tooLong) return fail('invalid', `Text is too long (${TEXT_MAX} characters at most)`);

      let ingredients: CleanIngredient[] | null = null;
      if (input.ingredients !== undefined) {
        const checked = await this.checkIngredients(input.ingredients, { cardUniqueId: current.keyCard?.cardUniqueId ?? null, groupId: current.keyGroup?.id ?? null });
        if (!checked.ok) return fail('invalid', checked.error);
        ingredients = checked.value;
      }

      await db.transaction(async (tx) => {
        await tx.update(synergies).set({
          title,
          reason: input.reason === undefined ? current.reason : cleanText(input.reason),
          requirement: input.requirement === undefined ? current.requirement : cleanText(input.requirement),
          updatedAt: new Date(),
        }).where(eq(synergies.id, id));
        if (ingredients) {
          await tx.delete(synergyIngredients).where(eq(synergyIngredients.synergyId, id));
          if (ingredients.length) {
            await tx.insert(synergyIngredients).values(ingredients.map((ing, position) => ({ id: nanoid(12), synergyId: id, ...ing, position })));
          }
        }
      });
      return this.requireSynergy(id);
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to update synergy' };
    }
  }

  /** Admin only. Example turns stay in the combo library, no longer attached. */
  async deleteSynergy(id: string, actor: ComboActor): AsyncResult<boolean> {
    if (!canDeleteCombo(actor)) return fail('forbidden', 'Only an admin can delete a synergy');
    try {
      const deleted = await db.delete(synergies).where(eq(synergies.id, id)).returning({ id: synergies.id });
      if (deleted.length === 0) return NOT_FOUND;
      return { success: true, data: true };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to delete synergy' };
    }
  }

  /** Attach a recorded turn to a synergy as an example of it (null detaches). The combo's author or an admin. */
  async setComboSynergy(comboId: string, synergyId: string | null, actor: ComboActor): AsyncResult<boolean> {
    try {
      const [combo] = await db.select({ id: combos.id, authorId: combos.authorId }).from(combos).where(eq(combos.id, comboId)).limit(1);
      if (!combo) return fail('not_found', 'Combo not found');
      if (!canEditCombo(actor, combo)) return fail('forbidden', 'Only the author or an admin can attach this combo');
      if (synergyId) {
        const [synergy] = await db.select({ id: synergies.id }).from(synergies).where(eq(synergies.id, synergyId)).limit(1);
        if (!synergy) return NOT_FOUND;
      }
      await db.update(combos).set({ synergyId, updatedAt: new Date() }).where(eq(combos.id, comboId));
      return { success: true, data: true };
    } catch (error: any) {
      return { success: false, error: error.message || 'Failed to attach combo' };
    }
  }

  private async requireSynergy(id: string): AsyncResult<Synergy> {
    const [synergy] = await this.load([id]);
    return synergy ? { success: true, data: synergy } : NOT_FOUND;
  }

  private async checkIngredients(
    list: IngredientInput[],
    key: { cardUniqueId: string | null; groupId: string | null },
  ): Promise<{ ok: true; value: CleanIngredient[] } | { ok: false; error: string }> {
    if (!Array.isArray(list)) return { ok: false, error: 'Ingredients must be a list' };
    if (list.length > MAX_INGREDIENTS) return { ok: false, error: `A synergy can list ${MAX_INGREDIENTS} ingredients at most` };
    const clean: CleanIngredient[] = [];
    for (const item of list) {
      const cardUniqueId = item?.cardUniqueId || null;
      const groupId = item?.groupId || null;
      if (Boolean(cardUniqueId) === Boolean(groupId)) return { ok: false, error: 'Each ingredient is one card or one card group' };
      const rating = item.rating ?? 'fine';
      if (!isRating(rating)) return { ok: false, error: 'Rating must be great, fine or playable' };
      if ((cardUniqueId && cardUniqueId === key.cardUniqueId) || (groupId && groupId === key.groupId)) {
        return { ok: false, error: 'The key cannot be its own ingredient' };
      }
      const reason = cleanText(item.reason);
      if (reason && reason.length > 300) return { ok: false, error: 'An ingredient reason is 300 characters at most' };
      clean.push({ cardUniqueId, groupId, rating, reason });
    }
    const cardIds = clean.flatMap((i) => (i.cardUniqueId ? [i.cardUniqueId] : []));
    if (cardIds.length) {
      const found = await db.select({ id: cards.cardUniqueId }).from(cards).where(inArray(cards.cardUniqueId, cardIds));
      const known = new Set(found.map((r) => r.id));
      const missing = cardIds.filter((id) => !known.has(id));
      if (missing.length) return { ok: false, error: `Unknown card: ${missing.join(', ')}` };
    }
    const groupIds = clean.flatMap((i) => (i.groupId ? [i.groupId] : []));
    if (groupIds.length) {
      const found = await db.select({ id: cardGroups.id }).from(cardGroups).where(inArray(cardGroups.id, groupIds));
      const known = new Set(found.map((r) => r.id));
      const missing = groupIds.filter((id) => !known.has(id));
      if (missing.length) return { ok: false, error: `Unknown card group: ${missing.join(', ')}` };
    }
    return { ok: true, value: clean };
  }

  /** Synergies by id, fully assembled, in the order asked for. */
  private async load(ids: string[]): Promise<Synergy[]> {
    if (ids.length === 0) return [];
    const rows = await db
      .select({
        id: synergies.id, authorId: synergies.authorId, keyCardUniqueId: synergies.keyCardUniqueId, keyGroupId: synergies.keyGroupId, title: synergies.title,
        reason: synergies.reason, requirement: synergies.requirement, createdAt: synergies.createdAt, updatedAt: synergies.updatedAt,
        authorUsername: users.username,
      })
      .from(synergies)
      .leftJoin(users, eq(users.id, synergies.authorId))
      .where(inArray(synergies.id, ids));
    if (rows.length === 0) return [];
    const found = rows.map((r) => r.id);

    const ingredientRows = await db.select().from(synergyIngredients)
      .where(inArray(synergyIngredients.synergyId, found)).orderBy(synergyIngredients.position);
    const exampleRows = await db.select({ id: combos.id, title: combos.title, synergyId: combos.synergyId, createdAt: combos.createdAt })
      .from(combos).where(inArray(combos.synergyId, found)).orderBy(desc(combos.createdAt));

    const cardInfo = await this.cardInfo([
      ...rows.flatMap((r) => (r.keyCardUniqueId ? [r.keyCardUniqueId] : [])),
      ...ingredientRows.flatMap((i) => (i.cardUniqueId ? [i.cardUniqueId] : [])),
    ]);
    const groupInfo = new Map<string, GroupSummary>();
    const groupIds = [...ingredientRows.flatMap((i) => (i.groupId ? [i.groupId] : [])), ...rows.flatMap((r) => (r.keyGroupId ? [r.keyGroupId] : []))];
    for (const groupId of new Set(groupIds)) {
      const group = await this.groups.getGroup(groupId, { memberLimit: GROUP_MEMBERS_SHOWN });
      if (group.success && group.data) {
        const { id, name, description, query, total, members } = group.data;
        groupInfo.set(groupId, { id, name, description, query, total, members });
      }
    }

    const unknownCard = (cardUniqueId: string): SynergyCard => ({ cardUniqueId, name: 'Unknown card', pitch: null, imageUrl: null, printingId: null });
    const byId = new Map(rows.map((row): [string, Synergy] => [row.id, {
      id: row.id,
      authorId: row.authorId,
      authorUsername: row.authorUsername,
      keyCard: row.keyCardUniqueId ? cardInfo.get(row.keyCardUniqueId) ?? unknownCard(row.keyCardUniqueId) : null,
      keyGroup: row.keyGroupId ? groupInfo.get(row.keyGroupId) ?? null : null,
      title: row.title,
      reason: row.reason,
      requirement: row.requirement,
      ingredients: ingredientRows.filter((i) => i.synergyId === row.id).map((i): SynergyIngredient => ({
        id: i.id,
        kind: i.groupId ? 'group' : 'card',
        rating: i.rating as Rating,
        reason: i.reason,
        card: i.cardUniqueId ? cardInfo.get(i.cardUniqueId) ?? unknownCard(i.cardUniqueId) : null,
        group: i.groupId ? groupInfo.get(i.groupId) ?? null : null,
      })),
      examples: exampleRows.filter((e) => e.synergyId === row.id).map((e) => ({ id: e.id, title: e.title })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }]));
    return ids.map((id) => byId.get(id)).filter((s): s is Synergy => Boolean(s));
  }

  /** Name, pitch and one image per card: has-image, then English, first. */
  private async cardInfo(cardIds: string[]): Promise<Map<string, SynergyCard>> {
    const out = new Map<string, SynergyCard>();
    const unique = [...new Set(cardIds)];
    if (unique.length === 0) return out;
    const { rows } = await pool.query<{ card_unique_id: string; display_name: string; pitch: number | null; image_url: string | null; printing_id: string | null }>(
      `SELECT c.card_unique_id, c.display_name, c.pitch, p.image_url, p.printing_id
         FROM cards c
         LEFT JOIN LATERAL (
           SELECT p.image_url, p.printing_id FROM printings p
            WHERE p.card_unique_id = c.card_unique_id
            ORDER BY (p.image_url IS NOT NULL) DESC, (p.language = 'en') DESC, p.set ASC NULLS LAST, p.edition ASC NULLS LAST
            LIMIT 1
         ) p ON true
        WHERE c.card_unique_id = ANY($1)`,
      [unique],
    );
    for (const r of rows) {
      out.set(r.card_unique_id, { cardUniqueId: r.card_unique_id, name: r.display_name, pitch: r.pitch, imageUrl: r.image_url, printingId: r.printing_id });
    }
    return out;
  }
}
