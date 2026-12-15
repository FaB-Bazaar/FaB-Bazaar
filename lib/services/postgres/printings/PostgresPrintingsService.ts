/**
 * PostgreSQL implementation of Printings Service
 *
 * Implements IPrintingsService using PostgreSQL + Drizzle ORM
 * Handles full card search with 50+ filters
 */

import { eq, and, or, sql, inArray, notInArray, isNull, desc, asc, gte, lte, type SQL } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { printings, cards, bannedCards, cardTranslations, cardFacetTags, cardFacetTagVotes, facetTagDefinitions, sets, tcgGroups, inventoryItems } from '@/lib/postgres/schema';
import { isFutureReleaseCard, isFutureSilverAgeCard } from '../future-release';
import { parsePrintCode, pickPrintingForCode, printCodeFromImageUrl } from '@/lib/import/print-code';
import type {
  IPrintingsService,
  PrintingDTO,
  SetGroupDTO,
  PrintingsSearchFilters,
  PrintingsSearchOptions,
  PrintingsSearchResult,
  PrintingsFilterValues,
  PriceStatistics,
  EssenceStatistics,
  CardSummaryDTO,
  CardTranslationDTO,
  HeroPoolFilters,
  HeroLegalityFlag,
  HeroLegalityRow,
  HeroFormat,
  PrintCodeResolution,
  PrintCodeCatalogRow,
} from '@/lib/services/contracts/IPrintingsService';
import { HERO_LEGALITY_FLAGS, HERO_FORMATS } from '@/lib/services/contracts/IPrintingsService';
import type { AsyncResult } from '@/lib/services/contracts/common';
import { HERO_CLASSES } from '@/lib/fab-constants/classes';
import { getHeroInfo, heroSpecializationName } from '@/lib/fab-constants/heroes';
import { KEYWORDS } from '@/lib/fab-constants/keywords';
import { rarityRank } from '../rarity-rank';
import { OFFICIAL_TALENTS } from '@/lib/talent-constants';

/**
 * Hero specializations: keywords carry "<name> specialization" (Singularity →
 * "teklovossen specialization"; "dromai or fai specialization" names two). A
 * card is legal only for the hero whose full name IS <name> or starts with
 * <name> + " " / "," — this drops every specialization no name part matches.
 */
function specializationCondition(heroName: string) {
  const hero = heroName.toLowerCase();
  return sql`NOT EXISTS (
    SELECT 1 FROM unnest(${cards.keywords}) AS kw
    WHERE kw LIKE '% specialization'
      AND NOT EXISTS (
        SELECT 1 FROM unnest(string_to_array(regexp_replace(kw, ' specialization$', ''), ' or ')) AS who
        WHERE ${hero} = who OR ${hero} LIKE who || ' %' OR ${hero} LIKE who || ',%'
      )
  )`;
}

export class PostgresPrintingsService implements IPrintingsService {
  /**
   * Search printings with filters and options
   */
  async searchPrintings(
    filters: PrintingsSearchFilters,
    options?: PrintingsSearchOptions
  ): AsyncResult<PrintingsSearchResult> {
    // Opt-in card-level grouping. Branches BEFORE the flat path so every
    // existing caller (card-search dialog, bulk, MCP) that omits the flag runs
    // the unchanged flat query and still receives every printing.
    if (options?.groupByCard) {
      return this.searchPrintingsGrouped(filters, options);
    }

    const startTime = Date.now();

    try {
      // Build where conditions
      const conditions = this.buildWhereConditions(filters, options);

      // Pagination
      const limit = options?.limit || 50;
      const page = options?.page || 1;
      const offset = (page - 1) * limit;

      // Sorting
      const orderByClause = this.buildOrderBy(options, filters.priceField, filters);

      // Execute query with JOIN (sets join feeds the canonical order-by tiebreak)
      const results = await db
        .select(this.buildSelectFields(filters.ownedByUserId))
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .leftJoin(sets, eq(sets.code, printings.set))
        .leftJoin(tcgGroups, eq(tcgGroups.groupId, printings.tcgGroupId))
        .leftJoin(
          cardTranslations,
          and(
            eq(cardTranslations.cardUniqueId, cards.cardUniqueId),
            eq(cardTranslations.language, printings.language)
          )
        )
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(...orderByClause)
        .limit(limit)
        .offset(offset);

      // Count total
      const [countResult] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .where(conditions.length > 0 ? and(...conditions) : undefined);

      const total = countResult?.count || 0;
      const pages = Math.ceil(total / limit);

      const executionTime = Date.now() - startTime;

      return {
        success: true,
        data: {
          printings: await this.enrichOtherFaces(results.map((row) => this.mapToPrintingDTO(row))),
          total,
          page,
          pages,
          queryInfo: {
            executionTime,
            filters,
          },
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to search printings',
      };
    }
  }

  /**
   * Card-level search: one row per card_unique_id, represented by its CHEAPEST
   * printing (tcg_low ASC, priced first). Used by price-aware grouped views.
   *
   * Shape: a DISTINCT ON subquery picks the representative printing per card,
   * then the outer query applies the user's sort + pagination. The total is the
   * distinct card count. Reuses the same WHERE builder + select projection +
   * row→DTO mapping as the flat path, so a representative row is a full
   * PrintingDTO (its own printing's set/foiling/price/image).
   */
  private async searchPrintingsGrouped(
    filters: PrintingsSearchFilters,
    options?: PrintingsSearchOptions
  ): AsyncResult<PrintingsSearchResult> {
    const startTime = Date.now();
    try {
      const conditions = this.buildWhereConditions(filters, options);
      const where = conditions.length > 0 ? and(...conditions) : undefined;

      const limit = options?.limit || 50;
      const page = options?.page || 1;
      const offset = (page - 1) * limit;

      // Reuse the shared projection, but give the two `created_at` columns
      // (printings + cards) explicit SQL aliases — otherwise they collide as
      // duplicate `created_at` columns inside the subquery. JS keys are
      // unchanged, so mapToPrintingDTO still works.
      const reprFields = {
        ...this.buildSelectFields(filters.ownedByUserId),
        printingCreatedAt: sql`${printings.createdAt}`.as('printing_created_at'),
        cardCreatedAt: sql`${cards.createdAt}`.as('card_created_at'),
        // Carry the representative's set release order so the outer sort can
        // order by it (edition tiebreak + the "set" sort itself).
        setReleaseOrder: sql`${sets.releaseOrder}`.as('set_release_order'),
        // How many printings this card has in the current filter scope. The
        // window is evaluated over the full matching set BEFORE DISTINCT ON
        // collapses it, so the surviving representative carries the true count.
        // Lets the dialog skip the per-card printings fetch for singletons.
        printingCount: sql<number>`count(*) OVER (PARTITION BY ${printings.cardUniqueId})::int`.as('printing_count'),
      };

      // Representative printing per card: the CANONICAL printing, mirroring
      // the client-side sortPrintings cascade — English first, Marvels last
      // globally, then the curated sets.display_order (live JOIN, so admin
      // reorders apply to search tiles immediately, no snapshot
      // regeneration), then within the set: edition (unlimited before 1st for
      // sets flagged unlimited_before_first), foiling (NF → RF → CF → GF),
      // price and printing_id as final tiebreaks. DISTINCT ON requires the
      // ORDER BY to lead with the distinct key.
      const repr = db
        .selectDistinctOn([printings.cardUniqueId], reprFields)
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .leftJoin(sets, eq(sets.code, printings.set))
        .leftJoin(tcgGroups, eq(tcgGroups.groupId, printings.tcgGroupId))
        .leftJoin(
          cardTranslations,
          and(
            eq(cardTranslations.cardUniqueId, cards.cardUniqueId),
            eq(cardTranslations.language, printings.language)
          )
        )
        .where(where)
        .orderBy(printings.cardUniqueId, ...this.canonicalPrintingOrder())
        .as('repr');

      // Outer: re-sort the representatives by the user's choice + paginate.
      const results = await db
        .select()
        .from(repr)
        .orderBy(...this.buildGroupedOrderBy(repr, options))
        .limit(limit)
        .offset(offset);

      // Total = distinct cards matching (not printings).
      const [countResult] = await db
        .select({ count: sql<number>`count(DISTINCT ${printings.cardUniqueId})::int` })
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .where(where);

      const total = countResult?.count || 0;
      const pages = Math.ceil(total / limit);

      return {
        success: true,
        data: {
          printings: await this.enrichOtherFaces(results.map((row) => this.mapToPrintingDTO(row))),
          total,
          page,
          pages,
          queryInfo: { executionTime: Date.now() - startTime, filters },
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to search printings (grouped)',
      };
    }
  }

  /**
   * Fill other_face_image_url / other_face_name on a PAGE of search DTOs
   * (never in the row select — per-candidate-row subqueries time out broad
   * searches). Two batched lookups:
   *   1. rows with a direct link → their exact partner printing
   *   2. rows still bare → SAME-SET sibling fallback: fab-cube's linkage is
   *      patchy across foiling variants of one product, so a linked sibling
   *      printing of the same card IN THE SAME SET donates the back face.
   *      Never across sets: double-sidedness is a property of the physical
   *      product, not the card — Crown of Providence is single-faced in UPR
   *      but the back of a double-sided LSS promo, and cross-set donation
   *      made every UPR single preview beside the promo.
   * Self-links (other_face_printing_id = printing_id, a corrupt fab-cube
   * back-row shape, ~307 rows) are ignored in both passes.
   */
  private async enrichOtherFaces(dtos: PrintingDTO[]): Promise<PrintingDTO[]> {
    const partnerIds = [...new Set(
      dtos.filter((d) => d.other_face_printing_id && d.other_face_printing_id !== d.printing_id)
        .map((d) => d.other_face_printing_id),
    )] as string[];
    if (partnerIds.length > 0) {
      const partners = await db
        .select({
          printingId: printings.printingId,
          imageUrl: printings.imageUrl,
          displayName: cards.displayName,
        })
        .from(printings)
        .innerJoin(cards, eq(cards.cardUniqueId, printings.cardUniqueId))
        .where(inArray(printings.printingId, partnerIds));
      const byId = new Map(partners.map((p) => [p.printingId, p]));
      for (const d of dtos) {
        // A self-linked row's own id can be IN the map (fetched as some
        // front's partner) — never let it render itself as its flip.
        if (d.other_face_printing_id === d.printing_id) continue;
        const p = d.other_face_printing_id ? byId.get(d.other_face_printing_id) : undefined;
        if (p) {
          d.other_face_image_url = p.imageUrl || null;
          d.other_face_name = p.displayName || null;
        }
      }
    }

    // Reverse pass: a back face whose stored link is missing or self-referential
    // (every fab-cube back row ships other_face = itself) takes the FRONT that
    // points at it — exact partner, same physical product.
    const reverseIds = dtos
      .filter((d) => !d.other_face_image_url && d.is_front_face === false &&
        (!d.other_face_printing_id || d.other_face_printing_id === d.printing_id))
      .map((d) => d.printing_id);
    if (reverseIds.length > 0) {
      const fronts = await db
        .select({
          backId: printings.otherFacePrintingId,
          frontId: printings.printingId,
          imageUrl: printings.imageUrl,
          displayName: cards.displayName,
          cardUniqueId: printings.cardUniqueId,
        })
        .from(printings)
        .innerJoin(cards, eq(cards.cardUniqueId, printings.cardUniqueId))
        .where(inArray(printings.otherFacePrintingId, reverseIds));
      const byBack = new Map(reverseIds.map((id) => [id, [] as typeof fronts]));
      for (const f of fronts) {
        if (f.backId && f.frontId !== f.backId) byBack.get(f.backId)?.push(f);
      }
      for (const d of dtos) {
        if (d.other_face_image_url) continue;
        // Same pick rule as migration 0105: a front of a DIFFERENT card first
        // (a same-card "front" is an i18n placeholder, not the physical other
        // face), then printing_id for determinism.
        const pick = (byBack.get(d.printing_id) ?? [])
          .sort((a, b) =>
            Number(b.cardUniqueId !== d.card_unique_id) - Number(a.cardUniqueId !== d.card_unique_id) ||
            a.frontId.localeCompare(b.frontId))[0];
        if (pick) {
          d.other_face_image_url = pick.imageUrl || null;
          d.other_face_name = pick.displayName || null;
        }
      }
    }

    const bareCardIds = [...new Set(
      dtos.filter((d) => !d.other_face_image_url).map((d) => d.card_unique_id).filter(Boolean),
    )] as string[];
    if (bareCardIds.length > 0) {
      const fallback = await db.execute(sql`
        SELECT DISTINCT ON (sib.card_unique_id, sib.set)
               sib.card_unique_id AS card_unique_id,
               sib.set AS set,
               p3.image_url AS image_url,
               c3.display_name AS display_name
          FROM ${printings} sib
          JOIN ${printings} p3 ON p3.printing_id = sib.other_face_printing_id
          JOIN ${cards} c3 ON c3.card_unique_id = p3.card_unique_id
         WHERE sib.card_unique_id IN (${sql.join(bareCardIds.map((id) => sql`${id}`), sql`, `)})
           AND sib.other_face_printing_id IS NOT NULL
           AND sib.other_face_printing_id <> sib.printing_id
           AND p3.image_url IS NOT NULL AND p3.image_url <> ''
         ORDER BY sib.card_unique_id, sib.set, sib.is_front_face DESC, sib.printing_id`);
      const byCardSet = new Map(
        (fallback.rows as Record<string, unknown>[]).map((r) => [`${r.card_unique_id}|${r.set}`, r]),
      );
      for (const d of dtos) {
        if (d.other_face_image_url || !d.card_unique_id) continue;
        const f = byCardSet.get(`${d.card_unique_id}|${d.set}`);
        if (f) {
          d.other_face_image_url = (f.image_url as string) || null;
          d.other_face_name = (f.display_name as string) || null;
        }
      }
    }
    return dtos;
  }

  /**
   * Order-by for the grouped outer query. Mirrors buildOrderBy but references
   * the DISTINCT ON subquery's columns (by select-field key) instead of the
   * base tables. Name is the secondary tiebreaker on every sort.
   */
  private buildGroupedOrderBy(repr: any, options?: PrintingsSearchOptions): any[] {
    const sortBy = options?.sortBy || 'name';
    const orderFn = options?.sortOrder === 'desc' ? desc : asc;
    switch (sortBy) {
      // The representative IS the cheapest printing, so sorting by its tcg_low
      // sorts cards by cheapest available price.
      case 'price':   return [orderFn(repr.tcgLow), asc(repr.name)];
      case 'power':   return [orderFn(repr.power), asc(repr.name)];
      case 'cost':    return [orderFn(repr.cost), asc(repr.name)];
      case 'defense': return [orderFn(repr.defense), asc(repr.name)];
      // Release order (oldest set first), then collector number within the set.
      case 'set':     return [orderFn(sql`COALESCE(${repr.setReleaseOrder}, 2147483647)`), orderFn(repr.collectorNumber), asc(repr.name)];
      case 'rarity':  return [orderFn(this.rarityRank(repr.rarity)), asc(repr.name)];
      case 'collector_number': return [orderFn(repr.collectorNumber), asc(repr.name)];
      // Pitch order; non-pitch (color='') always last in BOTH directions.
      case 'color':   return [asc(this.colorPitchRank(repr.color, options?.sortOrder)), asc(repr.name)];
      // Canonical foiling order: non-foil → rainbow → cold → gold.
      case 'foiling': return [orderFn(this.foilingRank(repr.foiling)), asc(repr.name)];
      // Alpha → First → Unlimited → Normal, then set release order, then collector number.
      case 'edition': return [
        orderFn(this.editionRank(repr.edition)),
        orderFn(sql`COALESCE(${repr.setReleaseOrder}, 2147483647)`),
        orderFn(repr.collectorNumber),
        asc(repr.name),
      ];
      // Name ties (same card across pitches, e.g. red/yellow/blue "Sink Below")
      // break by canonical pitch order red→yellow→blue, never arbitrarily.
      case 'name':
      default:        return [orderFn(repr.name), asc(this.colorPitchRank(repr.color))];
    }
  }

  /**
   * Curated facet tags for a card (reads the projected cards.facet_tags column).
   */
  async getCardFacetTags(cardUniqueId: string): AsyncResult<string[]> {
    try {
      const [row] = await db
        .select({ ft: cards.facetTags })
        .from(cards)
        .where(eq(cards.cardUniqueId, cardUniqueId))
        .limit(1);
      return { success: true, data: row ? [...row.ft].sort() : [] };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to read facet tags' };
    }
  }

  /**
   * Replace a card's curated facet tags. Validates against the card-facets
   * vocabulary, applies to ALL card_unique_ids sharing the display_name (facets
   * are intrinsic to the card's function, identical across pitch variants), and
   * projects into cards.facet_tags for fast search.
   */
  async setCardFacetTags(cardUniqueId: string, tags: string[]): AsyncResult<{ applied: number }> {
    try {
      const unique = [...new Set(tags)];
      // Validate against the runtime vocabulary (facet_tag_definitions), not the
      // compile-time const — so UI-created tags are accepted.
      if (unique.length > 0) {
        const known = await db
          .select({ id: facetTagDefinitions.id })
          .from(facetTagDefinitions)
          .where(inArray(facetTagDefinitions.id, unique));
        const knownIds = new Set(known.map((r) => r.id));
        const invalid = unique.filter((t) => !knownIds.has(t));
        if (invalid.length > 0) {
          return { success: false, error: `Invalid facet tags: ${invalid.join(', ')}` };
        }
      }

      const [card] = await db
        .select({ name: cards.displayName })
        .from(cards)
        .where(eq(cards.cardUniqueId, cardUniqueId))
        .limit(1);
      if (!card) return { success: false, error: 'Card not found' };

      const variants = await db
        .select({ id: cards.cardUniqueId })
        .from(cards)
        .where(eq(cards.displayName, card.name));

      for (const { id } of variants) {
        await db.delete(cardFacetTags).where(eq(cardFacetTags.cardUniqueId, id));
        if (unique.length > 0) {
          await db.insert(cardFacetTags).values(unique.map((tag) => ({ cardUniqueId: id, tag })));
        }
        await db.update(cards).set({ facetTags: unique }).where(eq(cards.cardUniqueId, id));
      }

      return { success: true, data: { applied: variants.length } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to set facet tags' };
    }
  }

  /**
   * Resolve multiple cards by name+pitch in a single DB query.
   * One round-trip regardless of how many cards are passed.
   */
  async bulkResolveByName(
    inputCards: Array<{ name: string; pitch?: number }>,
    sharedFilters?: Pick<PrintingsSearchFilters, 'heroClasses' | 'heroTalents' | 'heroEssences' | 'format' | 'frontFaceOnly'>
  ): AsyncResult<Array<{ name: string; pitch?: number; printings: PrintingDTO[] }>> {
    try {
      if (inputCards.length === 0) {
        return { success: true, data: [] };
      }

      // Normalize names and build per-entry conditions
      const normalized = inputCards.map(c => ({
        ...c,
        normalizedName: c.name
          .replace(/[\u2018\u2019\u0027\u0060]/g, "'")
          .toLowerCase()
          .trim(),
      }));

      // Per-card OR clause: (name = 'a' AND pitch = 1) OR (name = 'b' AND pitch = 2) OR ...
      const rowConditions = normalized.map(c => {
        const nameCond = eq(cards.name, c.normalizedName);
        if (c.pitch === undefined || c.pitch === 0) {
          return nameCond;
        }
        return and(nameCond, eq(cards.pitch, c.pitch))!;
      });

      // Shared AND constraints (hero legality, format legality)
      const sharedConditions = sharedFilters
        ? this.buildWhereConditions(sharedFilters)
        : [];

      // Final: AND(shared..., OR(perCard...))
      const whereClause = sharedConditions.length > 0
        ? and(...sharedConditions, or(...rowConditions))
        : or(...rowConditions);

      const results = await db
        .select(this.buildSelectFields())
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .leftJoin(sets, eq(sets.code, printings.set))
        .leftJoin(tcgGroups, eq(tcgGroups.groupId, printings.tcgGroupId))
        .leftJoin(
          cardTranslations,
          and(
            eq(cardTranslations.cardUniqueId, cards.cardUniqueId),
            eq(cardTranslations.language, printings.language)
          )
        )
        .where(whereClause)
        .orderBy(...this.buildOrderBy(undefined, undefined, {}));

      const dtos = results.map(row => this.mapToPrintingDTO(row));

      // Group results back to each input entry
      return {
        success: true,
        data: normalized.map(c => ({
          name: c.name,
          pitch: c.pitch,
          printings: dtos.filter(p => {
            const nameMatch = (p.name ?? '').toLowerCase() === c.normalizedName;
            if (c.pitch === undefined || c.pitch === 0) return nameMatch;
            return nameMatch && p.pitch === c.pitch;
          }),
        })),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to bulk resolve cards',
      };
    }
  }

  /**
   * Resolve collector numbers ("WTR001") to every printing that carries them,
   * in one query. See IPrintingsService.bulkResolveByCollectorNumber.
   */
  async bulkResolveByCollectorNumber(
    collectorNumbers: string[],
    sharedFilters?: Pick<PrintingsSearchFilters, 'heroClasses' | 'heroTalents' | 'heroEssences' | 'format'>
  ): AsyncResult<Array<{ collectorNumber: string; printings: PrintingDTO[] }>> {
    try {
      const normalized = collectorNumbers.map(n => n.trim().toUpperCase()).filter(Boolean);
      if (normalized.length === 0) {
        return { success: true, data: [] };
      }

      const sharedConditions = sharedFilters ? this.buildWhereConditions(sharedFilters) : [];
      const collectorCondition = inArray(printings.collectorNumber, [...new Set(normalized)]);
      const whereClause = sharedConditions.length > 0
        ? and(...sharedConditions, collectorCondition)
        : collectorCondition;

      const results = await db
        .select(this.buildSelectFields())
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .leftJoin(sets, eq(sets.code, printings.set))
        .leftJoin(tcgGroups, eq(tcgGroups.groupId, printings.tcgGroupId))
        .leftJoin(
          cardTranslations,
          and(
            eq(cardTranslations.cardUniqueId, cards.cardUniqueId),
            eq(cardTranslations.language, printings.language)
          )
        )
        .where(whereClause)
        .orderBy(...this.buildOrderBy(undefined, undefined, {}));

      const dtos = results.map(row => this.mapToPrintingDTO(row));

      return {
        success: true,
        data: normalized.map(collectorNumber => ({
          collectorNumber,
          printings: dtos.filter(p => (p.collector_number ?? '').toUpperCase() === collectorNumber),
        })),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to bulk resolve collector numbers',
      };
    }
  }

  /**
   * Resolve print codes (image id / CardVault print_id / printing_id, else
   * parsed attributes) to one printing each. See IPrintingsService.resolvePrintCodes.
   */
  async resolvePrintCodes(codes: string[]): AsyncResult<PrintCodeResolution[]> {
    try {
      const inputs = codes.map(c => c.trim());
      if (inputs.length === 0) return { success: true, data: [] };

      const selectWhere = (where: SQL | undefined) =>
        db
          .select({ ...this.buildSelectFields(), lssPrintCode: printings.lssPrintCode })
          .from(printings)
          .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
          .leftJoin(sets, eq(sets.code, printings.set))
          .leftJoin(tcgGroups, eq(tcgGroups.groupId, printings.tcgGroupId))
          .leftJoin(
            cardTranslations,
            and(
              eq(cardTranslations.cardUniqueId, cards.cardUniqueId),
              eq(cardTranslations.language, printings.language)
            )
          )
          .where(where);

      // Pass 1 — exact. Image ids are uppercase but printing_ids are
      // case-sensitive nanoids, so try each code as typed and uppercased.
      const variants = [...new Set(inputs.flatMap(c => [c, c.toUpperCase()]).filter(Boolean))];
      const exactRows = await selectWhere(
        or(
          inArray(sql`substring(${printings.imageUrl} from '/([^/]+)/public$')`, variants),
          inArray(sql`substring(${printings.imageUrl} from '/([^/]+)\\.(?:webp|png|jpe?g)$')`, variants),
          inArray(printings.lssPrintCode, variants),
          inArray(printings.printingId, variants),
        )
      );
      const exact = exactRows.map(row => ({
        dto: this.mapToPrintingDTO(row),
        imageCode: printCodeFromImageUrl(row.imageUrl),
        lssCode: row.lssPrintCode,
      }));

      const exactMatch = (code: string): PrintingDTO[] => {
        const forms = new Set([code, code.toUpperCase()]);
        for (const key of ['imageCode', 'lssCode'] as const) {
          const hits = exact.filter(e => e[key] !== null && forms.has(e[key] as string));
          if (hits.length > 0) return hits.map(e => e.dto);
        }
        return exact.filter(e => e.dto.printing_id === code).map(e => e.dto);
      };

      // Pass 2 — parse what didn't match exactly and pick by attributes.
      const unmatched = inputs.filter(c => c && exactMatch(c).length === 0);
      const parsed = new Map(unmatched.map(c => [c, parsePrintCode(c)]));
      const collectors = [...new Set([...parsed.values()].map(p => p.collector).filter(Boolean))];
      const byCollector = new Map<string, PrintingDTO[]>();
      if (collectors.length > 0) {
        const rows = await selectWhere(inArray(printings.collectorNumber, collectors));
        for (const row of rows) {
          const dto = this.mapToPrintingDTO(row);
          const key = (dto.collector_number ?? '').toUpperCase();
          byCollector.set(key, [...(byCollector.get(key) ?? []), dto]);
        }
      }

      const data = inputs.map((code): PrintCodeResolution => {
        const hits = code ? exactMatch(code) : [];
        if (hits.length === 1) return { code, status: 'ok', printing: hits[0] };
        if (hits.length > 1) return { code, status: 'ambiguous', candidates: hits };

        const attrs = parsed.get(code);
        if (!attrs) return { code, status: 'not_found' };
        const pool = byCollector.get(attrs.collector) ?? [];
        const pick = pickPrintingForCode(attrs, pool);
        if (pick.status === 'ok') {
          return { code, status: 'ok', printing: pool.find(p => p.printing_id === pick.printingId) };
        }
        if (pick.status === 'ambiguous') {
          const ids = new Set(pick.printingIds);
          return { code, status: 'ambiguous', candidates: pool.filter(p => ids.has(p.printing_id)) };
        }
        return { code, status: 'not_found' };
      });

      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to resolve print codes',
      };
    }
  }

  /**
   * Every printing + its unique print code. See IPrintingsService.listPrintCodeCatalog.
   */
  async listPrintCodeCatalog(): AsyncResult<PrintCodeCatalogRow[]> {
    try {
      const rows = await db
        .select({
          printingId: printings.printingId,
          imageUrl: printings.imageUrl,
          name: cards.displayName,
          pitch: cards.pitch,
          set: printings.set,
          collectorNumber: printings.collectorNumber,
          language: printings.language,
          foiling: printings.foiling,
          edition: printings.edition,
          artVariations: printings.artVariations,
          rarity: printings.rarity,
        })
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .orderBy(printings.set, printings.collectorNumber, printings.language, printings.printingId);

      const imageCode = rows.map(r => printCodeFromImageUrl(r.imageUrl));
      const uses = new Map<string, number>();
      for (const code of imageCode) if (code) uses.set(code, (uses.get(code) ?? 0) + 1);

      return {
        success: true,
        data: rows.map((r, i): PrintCodeCatalogRow => {
          const code = imageCode[i];
          return {
            print_code: code && uses.get(code) === 1 ? code : r.printingId,
            printing_id: r.printingId,
            name: r.name,
            pitch: r.pitch ?? null,
            set: r.set ?? '',
            collector_number: r.collectorNumber ?? '',
            language: r.language,
            foiling: r.foiling ?? '',
            edition: r.edition ?? '',
            art_variations: r.artVariations ?? [],
            rarity: r.rarity ?? '',
          };
        }),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list the print-code catalog',
      };
    }
  }

  /**
   * Get single printing by printing_id
   */
  async getPrintingById(printingId: string): AsyncResult<PrintingDTO | null> {
    try {
      const results = await db
        .select(this.buildSelectFields())
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .leftJoin(tcgGroups, eq(tcgGroups.groupId, printings.tcgGroupId))
        .leftJoin(
          cardTranslations,
          and(
            eq(cardTranslations.cardUniqueId, cards.cardUniqueId),
            eq(cardTranslations.language, printings.language)
          )
        )
        .where(eq(printings.printingId, printingId))
        .limit(1);

      if (!results || results.length === 0) {
        return { success: true, data: null };
      }

      return {
        success: true,
        data: this.mapToPrintingDTO(results[0]),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get printing by ID',
      };
    }
  }

  /**
   * List the TCGplayer groups (packs) present in a set, ordered by release.
   * Empty for ordinary single-group sets.
   */
  async getSetGroups(setCode: string): AsyncResult<SetGroupDTO[]> {
    try {
      const rows = await db
        .select({
          groupId: tcgGroups.groupId,
          name: tcgGroups.name,
          count: sql<number>`count(*)::int`,
        })
        .from(printings)
        .innerJoin(tcgGroups, eq(tcgGroups.groupId, printings.tcgGroupId))
        .where(eq(printings.set, setCode.toLowerCase()))
        .groupBy(tcgGroups.groupId, tcgGroups.name, tcgGroups.publishedOn)
        .orderBy(asc(tcgGroups.publishedOn), asc(tcgGroups.groupId));

      return { success: true, data: rows };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get set groups',
      };
    }
  }

  /**
   * List the distinct printing languages present in a set, English first
   * (then fr, ja, then others alphabetically).
   */
  async getSetLanguages(setCode: string): AsyncResult<string[]> {
    try {
      const rows = await db
        .selectDistinct({ language: printings.language })
        .from(printings)
        .where(eq(printings.set, setCode.toLowerCase()));

      const priority: Record<string, number> = { en: 0, fr: 1, ja: 2 };
      const langs = rows
        .map((r) => (r.language || 'en').toLowerCase())
        .sort((a, b) => {
          const pa = priority[a] ?? 3;
          const pb = priority[b] ?? 3;
          return pa !== pb ? pa - pb : a.localeCompare(b);
        });

      return { success: true, data: [...new Set(langs)] };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get set languages',
      };
    }
  }

  /**
   * Get all printings for a specific card
   */
  async getPrintingsForCard(
    cardId: string,
    options?: PrintingsSearchOptions
  ): AsyncResult<PrintingsSearchResult> {
    // Try as cardUniqueId first, then as name
    let result = await this.searchPrintings({ cardUniqueId: cardId }, options);

    if (result.success && result.data.total === 0) {
      // Try by name
      result = await this.searchPrintings({ name: cardId, exact: true }, options);
    }

    return result;
  }

  /**
   * Get multiple printings by their printing_id values
   */
  async getPrintingsByIds(
    printingIds: string[],
    options?: PrintingsSearchOptions
  ): AsyncResult<PrintingsSearchResult> {
    if (printingIds.length === 0) {
      return {
        success: true,
        data: {
          printings: [],
          total: 0,
          page: 1,
          pages: 0,
          queryInfo: { executionTime: 0, filters: { printingIds } },
        },
      };
    }

    return this.searchPrintings({ printingIds }, options);
  }

  /**
   * Get printings legal for a specific hero
   */
  async getPrintingsForHero(
    heroName: string,
    options?: PrintingsSearchOptions
  ): AsyncResult<PrintingsSearchResult> {
    return this.searchPrintings({ heroLegal: heroName }, options);
  }

  /**
   * Fetch the hero's full card pool as slim card-level summaries.
   * One row per unique card; representative printing chosen English-first
   * (imaged rows preferred), then by foiling priority. The representative is
   * both the tile face and QuickAdd's quick-add target, so it must be the
   * English printing whenever one exists.
   */
  async searchCardsForHero(filters: HeroPoolFilters): AsyncResult<CardSummaryDTO[]> {
    try {
      // Reuse the existing hero/format condition builder for parity with searchPrintings
      const conditions = this.buildWhereConditions({
        heroClasses: filters.heroClasses,
        heroTalents: filters.heroTalents,
        heroEssences: filters.heroEssences,
        format: filters.format as PrintingsSearchFilters['format'],
      });
      const whereClause = conditions.length > 0 ? and(...conditions) : sql`TRUE`;

      // DISTINCT ON picks one printing per card via foiling priority (matches
      // FOIL_PRIORITY in lib/fab-constants/sets.ts:415: standard → rainbow → cold → others → gold).
      // printings_count is a correlated subselect for the TOTAL printings of each
      // card (unfiltered) — UI uses this to show "12 printings" regardless of legality.
      const result = await db.execute(sql`
        SELECT DISTINCT ON (${cards.cardUniqueId})
          ${cards.cardUniqueId} AS card_unique_id,
          ${cards.name} AS name,
          ${cards.types} AS types,
          ${cards.pitch} AS pitch,
          ${cards.cost} AS cost,
          ${cards.defense} AS defense,
          ${cards.power} AS power,
          ${cards.health} AS health,
          ${cards.intelligence} AS intelligence,
          ${cards.keywords} AS keywords,
          ${cards.classes} AS classes,
          ${cards.talents} AS talents,
          ${cards.color} AS color,
          ${printings.printingId} AS representative_printing_id,
          ${printings.imageUrl} AS representative_image_url,
          (SELECT COUNT(*) FROM ${printings} p2 WHERE p2.card_unique_id = ${cards.cardUniqueId}) AS printings_count
        FROM ${cards}
        INNER JOIN ${printings} ON ${printings.cardUniqueId} = ${cards.cardUniqueId}
        WHERE ${whereClause}
        ORDER BY
          ${cards.cardUniqueId},
          (${printings.language} = 'en') DESC,
          (${printings.imageUrl} IS NOT NULL) DESC,
          CASE ${printings.foiling}
            WHEN 's' THEN 0
            WHEN 'n' THEN 0
            WHEN 'r' THEN 1
            WHEN 'c' THEN 2
            WHEN 'g' THEN 4
            ELSE 3
          END,
          ${printings.printingId}
      `);

      const data: CardSummaryDTO[] = (result.rows as Record<string, unknown>[]).map((r) => ({
        cardUniqueId: r.card_unique_id as string,
        name: r.name as string,
        types: (r.types as string[] | null) ?? [],
        pitch: (r.pitch as number | null) ?? null,
        cost: (r.cost as number | null) ?? null,
        defense: (r.defense as number | null) ?? null,
        power: (r.power as number | null) ?? null,
        health: (r.health as number | null) ?? null,
        intelligence: (r.intelligence as number | null) ?? null,
        keywords: (r.keywords as string[] | null) ?? [],
        classes: (r.classes as string[] | null) ?? [],
        talents: (r.talents as string[] | null) ?? [],
        color: (r.color as string | null) ?? '',
        representativePrintingId: r.representative_printing_id as string,
        representativeImageUrl: (r.representative_image_url as string | null) ?? null,
        printingsCount: Number(r.printings_count) || 1,
      }));

      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to search cards for hero',
      };
    }
  }

  /**
   * Resolve a set of card_unique_ids to one representative printing each.
   * Mirrors searchCardsForHero's DISTINCT ON + foiling-priority selection but
   * filters by an explicit id set instead of hero/format. Returns exactly one
   * row per known card (no printing duplicates, no truncation); unknown ids are
   * dropped. Empty input short-circuits without a DB round trip.
   */
  async getCardSummariesByUniqueIds(cardUniqueIds: string[]): AsyncResult<CardSummaryDTO[]> {
    try {
      if (cardUniqueIds.length === 0) {
        return { success: true, data: [] };
      }

      // DISTINCT ON picks one representative printing per card: English first
      // (imaged rows preferred), then the EARLIEST set (the card's original
      // art), then non-foil within that set, then printingId.
      // printings_count is a correlated subselect for the TOTAL printings of each card.
      const result = await db.execute(sql`
        SELECT DISTINCT ON (${cards.cardUniqueId})
          ${cards.cardUniqueId} AS card_unique_id,
          ${cards.name} AS name,
          ${cards.types} AS types,
          ${cards.pitch} AS pitch,
          ${cards.cost} AS cost,
          ${cards.defense} AS defense,
          ${cards.power} AS power,
          ${cards.health} AS health,
          ${cards.intelligence} AS intelligence,
          ${cards.keywords} AS keywords,
          ${cards.classes} AS classes,
          ${cards.talents} AS talents,
          ${cards.color} AS color,
          ${printings.printingId} AS representative_printing_id,
          ${printings.imageUrl} AS representative_image_url,
          (SELECT COUNT(*) FROM ${printings} p2 WHERE p2.card_unique_id = ${cards.cardUniqueId}) AS printings_count
        FROM ${cards}
        INNER JOIN ${printings} ON ${printings.cardUniqueId} = ${cards.cardUniqueId}
        LEFT JOIN ${sets} ON ${sets.code} = ${printings.set}
        WHERE ${inArray(cards.cardUniqueId, cardUniqueIds)}
        ORDER BY
          ${cards.cardUniqueId},
          (${printings.language} = 'en') DESC,
          -- Deterministically-keyed images outrank printing_id-keyed ones: a
          -- URL embedding the row's own printing_id is either a deleted
          -- pre-2026-07 Cloudflare image (dead link) or a kept alt-art
          -- collision variant — a fallback either way, never the first pick.
          (${printings.imageUrl} IS NOT NULL AND ${printings.imageUrl} NOT LIKE '%/' || ${printings.printingId} || '/%') DESC,
          (${printings.imageUrl} IS NOT NULL) DESC,
          COALESCE(${sets.releaseOrder}, 2147483647) ASC,
          CASE ${printings.foiling}
            WHEN 's' THEN 0
            WHEN 'n' THEN 0
            WHEN 'r' THEN 1
            WHEN 'c' THEN 2
            WHEN 'g' THEN 4
            ELSE 3
          END,
          ${printings.printingId}
      `);

      const data: CardSummaryDTO[] = (result.rows as Record<string, unknown>[]).map((r) => ({
        cardUniqueId: r.card_unique_id as string,
        name: r.name as string,
        types: (r.types as string[] | null) ?? [],
        pitch: (r.pitch as number | null) ?? null,
        cost: (r.cost as number | null) ?? null,
        defense: (r.defense as number | null) ?? null,
        power: (r.power as number | null) ?? null,
        health: (r.health as number | null) ?? null,
        intelligence: (r.intelligence as number | null) ?? null,
        keywords: (r.keywords as string[] | null) ?? [],
        classes: (r.classes as string[] | null) ?? [],
        talents: (r.talents as string[] | null) ?? [],
        color: (r.color as string | null) ?? '',
        representativePrintingId: r.representative_printing_id as string,
        representativeImageUrl: (r.representative_image_url as string | null) ?? null,
        printingsCount: Number(r.printings_count) || 1,
      }));

      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to resolve card summaries',
      };
    }
  }

  /**
   * Bulk card_translations lookup for one language. Cards without a
   * translation row are omitted (callers COALESCE to English). Empty input
   * short-circuits without a DB round trip.
   */
  async getCardTranslations(
    cardUniqueIds: string[],
    language: string
  ): AsyncResult<CardTranslationDTO[]> {
    try {
      if (cardUniqueIds.length === 0) {
        return { success: true, data: [] };
      }

      const rows = await db
        .select({
          cardUniqueId: cardTranslations.cardUniqueId,
          language: cardTranslations.language,
          name: cardTranslations.name,
          displayName: cardTranslations.displayName,
          text: cardTranslations.text,
        })
        .from(cardTranslations)
        .where(and(
          inArray(cardTranslations.cardUniqueId, cardUniqueIds),
          eq(cardTranslations.language, language.toLowerCase()),
        ));

      return { success: true, data: rows };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fetch card translations',
      };
    }
  }

  /**
   * Resolve a native-language card name to card ids via card_translations.
   * Whole-phrase substring, accent/case-insensitive — the same
   * immutable_unaccent ILIKE idiom as English strict-mode name matching.
   * Searched across all languages; shortest (closest) names first, capped so
   * a generic fragment can't flood the caller.
   */
  async getCardIdsByTranslatedName(
    name: string
  ): AsyncResult<Array<{ cardUniqueId: string; language: string; displayName: string }>> {
    try {
      const normalized = name.trim().toLowerCase();
      if (!normalized) {
        return { success: true, data: [] };
      }

      const rows = await db
        .select({
          cardUniqueId: cardTranslations.cardUniqueId,
          language: cardTranslations.language,
          displayName: cardTranslations.displayName,
        })
        .from(cardTranslations)
        .where(sql`immutable_unaccent(${cardTranslations.name}) ILIKE immutable_unaccent(${'%' + normalized + '%'})`)
        .orderBy(sql`length(${cardTranslations.name}) ASC`, cardTranslations.cardUniqueId)
        .limit(25);

      return { success: true, data: rows };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to resolve translated card name',
      };
    }
  }

  /**
   * Card-name vocabulary for the banner scanner: one entry per display name with all its pitches and its
   * de/es/fr/it translations (ja stays out until the scanner reads Japanese).
   */
  async getScanNameIndex(): AsyncResult<Array<{ name: string; pitches: Array<number | null>; translations: string[] }>> {
    try {
      const names = await db.execute(sql`
        SELECT ${cards.displayName} AS name, array_agg(DISTINCT ${cards.pitch}) AS pitches
          FROM ${cards}
         GROUP BY ${cards.displayName}`);
      const translated = await db.execute(sql`
        SELECT c.display_name AS name, array_agg(DISTINCT t.display_name) AS translations
          FROM ${cardTranslations} t
          JOIN ${cards} c ON c.card_unique_id = t.card_unique_id
         WHERE t.language IN ('de', 'es', 'fr', 'it')
           AND lower(t.display_name) <> lower(c.display_name)
         GROUP BY c.display_name`);
      const byName = new Map(
        (translated.rows as Array<{ name: string; translations: string[] }>).map((r) => [r.name, r.translations]),
      );
      return {
        success: true,
        data: (names.rows as Array<{ name: string; pitches: Array<number | null> }>).map((r) => ({
          name: r.name,
          pitches: r.pitches,
          translations: byName.get(r.name) ?? [],
        })),
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to build the scan name index' };
    }
  }

  /**
   * Get elemental cards by essence type(s)
   */
  async getElementalCards(
    essenceTypes: string[],
    options?: PrintingsSearchOptions
  ): AsyncResult<PrintingsSearchResult> {
    return this.searchPrintings({ talents: essenceTypes }, options);
  }

  /**
   * Get cards by class and/or talent combination
   */
  async getCardsByClassTalent(
    classes?: string[],
    talents?: string[],
    options?: PrintingsSearchOptions
  ): AsyncResult<PrintingsSearchResult> {
    return this.searchPrintings({ classes, talents }, options);
  }

  /**
   * Get available filter values for faceted search
   */
  async getFilterValues(): AsyncResult<PrintingsFilterValues> {
    try {
      const [sets, editions, foilings, rarities, types, traits, keywords, colors, classesData, talentsData] =
        await Promise.all([
          db.selectDistinct({ value: printings.set }).from(printings).orderBy(asc(printings.set)),
          db.selectDistinct({ value: printings.edition }).from(printings).orderBy(asc(printings.edition)),
          db.selectDistinct({ value: printings.foiling }).from(printings).orderBy(asc(printings.foiling)),
          db.selectDistinct({ value: printings.rarity }).from(printings).orderBy(asc(printings.rarity)),
          db.select({ value: sql<string>`unnest(${cards.types})` }).from(cards).groupBy(sql`unnest(${cards.types})`),
          db.select({ value: sql<string>`unnest(${cards.traits})` }).from(cards).groupBy(sql`unnest(${cards.traits})`),
          db.select({ value: sql<string>`unnest(${cards.keywords})` }).from(cards).groupBy(sql`unnest(${cards.keywords})`),
          db.selectDistinct({ value: cards.color }).from(cards).where(sql`${cards.color} != ''`).orderBy(asc(cards.color)),
          db.select({ value: sql<string>`unnest(${cards.classes})` }).from(cards).groupBy(sql`unnest(${cards.classes})`),
          db.select({ value: sql<string>`unnest(${cards.talents})` }).from(cards).groupBy(sql`unnest(${cards.talents})`),
        ]);

      // Get artists from printings (array field)
      const artistsData = await db
        .select({ value: sql<string>`unnest(${printings.artists})` })
        .from(printings)
        .groupBy(sql`unnest(${printings.artists})`);

      return {
        success: true,
        data: {
          sets: sets.map((row) => row.value),
          editions: editions.map((row) => row.value),
          foilings: foilings.map((row) => row.value),
          rarities: rarities.map((row) => row.value),
          artists: artistsData.map((row) => row.value),
          types: types.map((row) => row.value),
          traits: traits.map((row) => row.value),
          keywords: keywords.map((row) => row.value),
          colors: colors.map((row) => row.value),
          classes: classesData.map((row) => row.value),
          talents: talentsData.map((row) => row.value),
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get filter values',
      };
    }
  }

  /**
   * Get essence statistics
   */
  async getEssenceStatistics(): AsyncResult<EssenceStatistics> {
    try {
      const [earthCount, iceCount, lightningCount, lightCount] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` }).from(cards).where(eq(cards.hasEarth, true)),
        db.select({ count: sql<number>`count(*)::int` }).from(cards).where(eq(cards.hasIce, true)),
        db.select({ count: sql<number>`count(*)::int` }).from(cards).where(eq(cards.hasLightning, true)),
        db.select({ count: sql<number>`count(*)::int` }).from(cards).where(eq(cards.hasLight, true)),
      ]);

      // Combinations
      const [earthIce, earthLightning, iceLightning, earthLight, iceLight, lightningLight] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(cards)
          .where(and(eq(cards.hasEarth, true), eq(cards.hasIce, true))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(cards)
          .where(and(eq(cards.hasEarth, true), eq(cards.hasLightning, true))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(cards)
          .where(and(eq(cards.hasIce, true), eq(cards.hasLightning, true))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(cards)
          .where(and(eq(cards.hasEarth, true), eq(cards.hasLight, true))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(cards)
          .where(and(eq(cards.hasIce, true), eq(cards.hasLight, true))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(cards)
          .where(and(eq(cards.hasLightning, true), eq(cards.hasLight, true))),
      ]);

      return {
        success: true,
        data: {
          earth: earthCount[0]?.count || 0,
          ice: iceCount[0]?.count || 0,
          lightning: lightningCount[0]?.count || 0,
          light: lightCount[0]?.count || 0,
          combinations: {
            earth_ice: earthIce[0]?.count || 0,
            earth_lightning: earthLightning[0]?.count || 0,
            ice_lightning: iceLightning[0]?.count || 0,
            earth_light: earthLight[0]?.count || 0,
            ice_light: iceLight[0]?.count || 0,
            lightning_light: lightningLight[0]?.count || 0,
          },
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get essence statistics',
      };
    }
  }

  /**
   * Get price statistics for filtered cards
   */
  async getPriceStatistics(
    filters?: PrintingsSearchFilters
  ): AsyncResult<PriceStatistics> {
    try {
      const conditions = this.buildWhereConditions(filters || {});

      const results = await db
        .select({
          count: sql<number>`count(*)::int`,
          avgPrice: sql<number>`avg(${printings.tcgMarket})::real`,
          minPrice: sql<number>`min(${printings.tcgMarket})::real`,
          maxPrice: sql<number>`max(${printings.tcgMarket})::real`,
          totalValue: sql<number>`sum(${printings.tcgMarket})::real`,
          budget: sql<number>`count(*) FILTER (WHERE ${printings.isBudget})::int`,
          under5: sql<number>`count(*) FILTER (WHERE ${printings.isUnder5})::int`,
          under10: sql<number>`count(*) FILTER (WHERE ${printings.isUnder10})::int`,
          under25: sql<number>`count(*) FILTER (WHERE ${printings.isUnder25})::int`,
          under50: sql<number>`count(*) FILTER (WHERE ${printings.isUnder50})::int`,
          under100: sql<number>`count(*) FILTER (WHERE ${printings.isUnder100})::int`,
          expensive: sql<number>`count(*) FILTER (WHERE ${printings.isExpensive})::int`,
        })
        .from(printings)
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .where(conditions.length > 0 ? and(...conditions) : undefined);

      const stats = results[0];

      return {
        success: true,
        data: {
          count: stats?.count || 0,
          avgPrice: stats?.avgPrice || 0,
          minPrice: stats?.minPrice || 0,
          maxPrice: stats?.maxPrice || 0,
          totalValue: stats?.totalValue || 0,
          priceRanges: {
            budget: stats?.budget || 0,
            under5: stats?.under5 || 0,
            under10: stats?.under10 || 0,
            under25: stats?.under25 || 0,
            under50: stats?.under50 || 0,
            under100: stats?.under100 || 0,
            expensive: stats?.expensive || 0,
          },
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get price statistics',
      };
    }
  }

  /**
   * Get deck building cards for a hero
   */
  async getDeckBuildingCards(
    heroName: string,
    additionalFilters?: PrintingsSearchFilters,
    options?: PrintingsSearchOptions
  ): AsyncResult<PrintingsSearchResult> {
    // Combine hero filter with additional filters, exclude heroes
    const filters: PrintingsSearchFilters = {
      ...additionalFilters,
      heroLegal: heroName,
      isHero: false, // Exclude hero cards
    };

    return this.searchPrintings(filters, options);
  }

  // ============================================================================
  // HELPER METHODS
  // ============================================================================

  /**
   * Build SELECT fields for printing queries
   */
  private buildSelectFields(ownedByUserId?: string) {
    return {
      // "Your collection" searches only: copies of this CARD across every
      // printing the user owns (quantity > 0). Omitted otherwise so shared,
      // cacheable searches stay user-agnostic. Correlated, but the owned row
      // set is small (bounded by the user's collection).
      ...(ownedByUserId ? {
        ownedQuantity: sql<number>`(
          SELECT COALESCE(SUM(${inventoryItems.quantity}), 0)::int FROM ${inventoryItems}
          JOIN printings ip ON ip.printing_id = ${inventoryItems.printingId}
          WHERE ${inventoryItems.userId} = ${ownedByUserId} AND ${inventoryItems.quantity} > 0
            AND ip.card_unique_id = ${cards.cardUniqueId}
        )`.as('owned_quantity'),
      } : {}),
      // Printing fields
      printingId: printings.printingId,
      cardUniqueId: printings.cardUniqueId,
      setPrintingUniqueId: printings.setPrintingUniqueId,
      collectorNumber: printings.collectorNumber,
      set: printings.set,
      edition: printings.edition,
      foiling: printings.foiling,
      rarity: printings.rarity,
      language: printings.language,
      artists: printings.artists,
      artVariations: printings.artVariations,
      flavorText: printings.flavorText,
      imageUrl: printings.imageUrl,
      tcgplayerProductId: printings.tcgplayerProductId,
      tcgplayerUrl: printings.tcgplayerUrl,
      // TCGplayer group (pack) this printing belongs to. Aliased explicitly so
      // tcg_groups.name doesn't collide with cards.name in the grouped subquery.
      tcgGroupId: printings.tcgGroupId,
      tcgGroupName: sql<string | null>`${tcgGroups.name}`.as('tcg_group_name'),
      tcgLow: printings.tcgLow,
      tcgMid: printings.tcgMid,
      tcgHigh: printings.tcgHigh,
      tcgMarket: printings.tcgMarket,
      priceUpdatedAt: printings.priceUpdatedAt,
      // Printing boolean flags
      isFirstEdition: printings.isFirstEdition,
      isUnlimited: printings.isUnlimited,
      isNormalEdition: printings.isNormalEdition,
      isNormalFoil: printings.isNormalFoil,
      isRainbowFoil: printings.isRainbowFoil,
      isColdFoil: printings.isColdFoil,
      isExtendedArt: printings.isExtendedArt,
      foilInsetTop: printings.foilInsetTop,
      foilInsetRight: printings.foilInsetRight,
      foilInsetBottom: printings.foilInsetBottom,
      foilInsetLeft: printings.foilInsetLeft,
      foilInsetRound: printings.foilInsetRound,
      isCommon: printings.isCommon,
      isRare: printings.isRare,
      isSuperRare: printings.isSuperRare,
      isMajestic: printings.isMajestic,
      isLegendary: printings.isLegendary,
      isFabled: printings.isFabled,
      isPromo: printings.isPromo,
      isBudget: printings.isBudget,
      isUnder5: printings.isUnder5,
      isUnder10: printings.isUnder10,
      isUnder25: printings.isUnder25,
      isUnder50: printings.isUnder50,
      isUnder100: printings.isUnder100,
      isExpensive: printings.isExpensive,
      isPremium: printings.isPremium,
      expansionSlot: printings.expansionSlot,
      printingCreatedAt: printings.createdAt,
      // DFC face linkage. Only the cheap row-level columns live in the select
      // — anything heavier is evaluated per CANDIDATE row (pre-sort/limit) and
      // times out broad searches. The card-level sibling fallback (fab-cube's
      // linkage is patchy across foiling variants) happens post-pagination in
      // enrichOtherFaces() over the ≤ page-size result.
      otherFacePrintingId: printings.otherFacePrintingId,
      isFrontFace: printings.isFrontFace,
      // Card fields via JOIN
      name: cards.name,
      displayName: cards.displayName,
      // Rendered rules text from card_translations (matches printings.language).
      // cards.text is the lowercased searchable copy; falls back only when no
      // translation row exists for the printing's language.
      text: sql<string | null>`COALESCE(${cardTranslations.text}, ${cards.text})`.as('text'),
      searchableText: cards.searchableText,
      typeText: cards.typeText,
      typeTextDisplay: cards.typeTextDisplay,
      types: cards.types,
      traits: cards.traits,
      keywords: cards.keywords,
      keywordsDisplay: cards.keywordsDisplay,
      abilities: cards.abilities,
      facetTags: cards.facetTags,
      classes: cards.classes,
      talents: cards.talents,
      power: cards.power,
      powerText: cards.powerText,
      cost: cards.cost,
      costText: cards.costText,
      defense: cards.defense,
      defenseText: cards.defenseText,
      arcane: cards.arcane,
      arcaneText: cards.arcaneText,
      pitch: cards.pitch,
      pitchText: cards.pitchText,
      health: cards.health,
      intelligence: cards.intelligence,
      color: cards.color,
      // Card boolean flags
      isAction: cards.isAction,
      isAttack: cards.isAttack,
      isDefenseReaction: cards.isDefenseReaction,
      isInstant: cards.isInstant,
      isEquipment: cards.isEquipment,
      isWeapon: cards.isWeapon,
      isHero: cards.isHero,
      isGeneric: cards.isGeneric,
      isBrute: cards.isBrute,
      isGuardian: cards.isGuardian,
      isMechanologist: cards.isMechanologist,
      isRanger: cards.isRanger,
      isRuneblade: cards.isRuneblade,
      isWarrior: cards.isWarrior,
      isNinja: cards.isNinja,
      isWizard: cards.isWizard,
      isNecromancer: cards.isNecromancer,
      hasChaos: cards.hasChaos,
      hasLight: cards.hasLight,
      hasRoyal: cards.hasRoyal,
      hasDraconic: cards.hasDraconic,
      hasLightning: cards.hasLightning,
      hasShadow: cards.hasShadow,
      hasEarth: cards.hasEarth,
      hasMystic: cards.hasMystic,
      hasRevered: cards.hasRevered,
      hasIce: cards.hasIce,
      hasReviled: cards.hasReviled,
      hasPirate: cards.hasPirate,
      hasElemental: cards.hasElemental,
      isGenericOnly: cards.isGenericOnly,
      hasClassAndTalent: cards.hasClassAndTalent,
      hasClassOnly: cards.hasClassOnly,
      hasTalentOnly: cards.hasTalentOnly,
      blitzLegal: cards.blitzLegal,
      ccLegal: cards.ccLegal,
      commonerLegal: cards.commonerLegal,
      llLegal: cards.llLegal,
      silverAgeLegal: cards.silverAgeLegal,
      blitzBanned: cards.blitzBanned,
      ccBanned: cards.ccBanned,
      commonerBanned: cards.commonerBanned,
      llBanned: cards.llBanned,
      silverAgeBanned: cards.silverAgeBanned,
      blitzSuspended: cards.blitzSuspended,
      ccSuspended: cards.ccSuspended,
      commonerSuspended: cards.commonerSuspended,
      llRestricted: cards.llRestricted,
      silverAgeSuspended: cards.silverAgeSuspended,
      // Future Classic Constructed input: printed in a set that hasn't released yet.
      // .as() — the groupByCard path re-selects this from a subquery, and drizzle
      // needs an alias to reference a raw SQL field there.
      futureRelease: isFutureReleaseCard(cards.cardUniqueId).as('future_release'),
      // Silver Age's spoiler-season input (future release AND Silver Age eligible).
      futureSilverAge: isFutureSilverAgeCard(cards.cardUniqueId, cards.types).as('future_silver_age'),
      cardCreatedAt: cards.createdAt,
    };
  }

  /**
   * Build WHERE conditions from filters
   * Implements 50+ filter options
   */
  private buildWhereConditions(
    filters: PrintingsSearchFilters,
    options?: PrintingsSearchOptions
  ): any[] {
    const conditions: any[] = [];
    const lc = (arr: readonly string[]): string[] =>
      arr.map(s => (typeof s === 'string' ? s.toLowerCase() : s));

    // ===== YOUR COLLECTION =====
    // Printing-level: the user owns specific printings, and a grouped search
    // must represent a card by an owned printing (not the canonical one).
    if (filters.ownedByUserId) {
      conditions.push(sql`${printings.printingId} IN (
        SELECT ${inventoryItems.printingId} FROM ${inventoryItems}
        WHERE ${inventoryItems.userId} = ${filters.ownedByUserId} AND ${inventoryItems.quantity} > 0
      )`);
    }

    // ===== DOUBLE-FACED BACKS =====
    if (filters.frontFaceOnly) {
      conditions.push(eq(printings.isFrontFace, true));
    }

    // ===== IDENTIFIERS =====
    if (filters.cardUniqueId) {
      conditions.push(eq(cards.cardUniqueId, filters.cardUniqueId));
    }

    if (filters.cardUniqueIds && filters.cardUniqueIds.length > 0) {
      conditions.push(inArray(cards.cardUniqueId, filters.cardUniqueIds));
    }

    if (filters.printingIds && filters.printingIds.length > 0) {
      conditions.push(inArray(printings.printingId, filters.printingIds));
    }

    if (filters.collectorNumber) {
      if (Array.isArray(filters.collectorNumber)) {
        conditions.push(inArray(printings.collectorNumber, filters.collectorNumber));
      } else {
        conditions.push(eq(printings.collectorNumber, filters.collectorNumber));
      }
    }

    // ===== TEXT SEARCHES =====
    if (filters.name) {
      const normalizedName = filters.name
        .replace(/[\u2018\u2019\u0027\u0060]/g, "'")
        .toLowerCase()
        .trim();

      if (filters.exact) {
        conditions.push(eq(cards.name, normalizedName));
      } else if (options?.searchMode === 'strict') {
        // Strict mode: whole-phrase substring match only, no word splitting, no fuzzy matching.
        // Prevents "mangle" from matching "Entangle", "widow claw" matches "Widow Claw Tarsus" as a phrase.
        // Accent-insensitive (immutable_unaccent both sides, backed by
        // cards_name_unaccent_trgm_idx) so "tropal" matches "Trōpal-Dhani".
        const phraseCondition = sql`immutable_unaccent(${cards.name}) ILIKE immutable_unaccent(${'%' + normalizedName + '%'})`;
        if (/^[a-zA-Z0-9]{2,5}\d{2,4}$/.test(normalizedName)) {
          conditions.push(or(phraseCondition, sql`LOWER(${printings.collectorNumber}) = ${normalizedName}`));
        } else {
          conditions.push(phraseCondition);
        }
      } else {
        // Broad mode (default): typo-tolerant name matching against cards.name only.
        // 1. ILIKE per term handles out-of-order words (e.g. "skeleta bloodsheath")
        // 2. word_similarity handles typos (e.g. "bloodsheat" → "bloodsheath")
        // cards.name is stored lowercased and has a gin_trgm index, so ILIKE on the
        // lowercased query hits the index. Rule text and displayName are not searched
        // here — use filters.text or filters.searchableText for rule-text search.
        const terms = normalizedName.split(/\s+/).filter(t => t.length > 0 && t !== '//');
        const termConditions = terms.map(term => sql`${cards.name} ILIKE ${`%${term}%`}`);

        const nameSearch = or(
          and(...termConditions),
          sql`word_similarity(${normalizedName}, ${cards.name}) > 0.4`
        );

        // Collector number support: if the query looks like a collector number (e.g., arc123, wtr333, her001),
        // also match against printings.collectorNumber (stored as uppercase, e.g., ARC123)
        if (/^[a-zA-Z0-9]{2,5}\d{2,4}$/.test(normalizedName)) {
          conditions.push(or(nameSearch, sql`LOWER(${printings.collectorNumber}) = ${normalizedName}`));
        } else {
          conditions.push(nameSearch);
        }
      }
    }

    if (filters.text) {
      conditions.push(sql`${cards.text} ILIKE ${`%${filters.text}%`}`);
    }

    if (filters.searchableText) {
      const normalizedQuery = filters.searchableText
        .replace(/[\u2018\u2019\u0027\u0060]/g, "'")
        .toLowerCase()
        .trim();

      // Known FaB word dictionaries (from fab-constants)
      const knownClasses = HERO_CLASSES as readonly string[];
      const knownTalents = OFFICIAL_TALENTS as readonly string[];
      const knownKeywords = KEYWORDS as readonly string[];

      // Filter out "//" — it's a split-card name separator, not a search token
      const terms = normalizedQuery.split(/\s+/).filter(t => t.length > 0 && t !== '//');

      const termConditions = terms.map(term => {
        // Base: the word must appear in name, displayName, rule text, or searchable text
        const overlapConditions: any[] = [
          sql`${cards.searchableText} ILIKE ${`%${term}%`}`,
          sql`${cards.name} ILIKE ${`%${term}%`}`,
          sql`${cards.displayName} ILIKE ${`%${term}%`}`,
          sql`${cards.text} ILIKE ${`%${term}%`}`,
        ];

        // Smart overlap: if it's a known class/talent/keyword, also check typed arrays
        // This solves the "Bash Brute" problem - "brute" in card name vs brute class
        if (knownClasses.includes(term)) {
          overlapConditions.push(sql`${cards.classes} && ARRAY[${term}]::text[]`);
        }
        if (knownTalents.includes(term)) {
          overlapConditions.push(sql`${cards.talents} && ARRAY[${term}]::text[]`);
        }
        if (knownKeywords.includes(term)) {
          overlapConditions.push(sql`${cards.keywords} && ARRAY[${term}]::text[]`);
        }

        // Collector number support: e.g., arc123, wtr333, her001
        if (/^[a-zA-Z0-9]{2,5}\d{2,4}$/.test(term)) {
          overlapConditions.push(sql`LOWER(${printings.collectorNumber}) = ${term}`);
        }

        return or(...overlapConditions);
      });

      // Card must satisfy ALL typed words (AND logic), with a word_similarity fallback
      // so single-character typos mid-word (e.g. "graves" → "greaves") still find results.
      const strictMatch = and(...termConditions);
      const fuzzyMatch = sql`word_similarity(${normalizedQuery}, ${cards.name}) > 0.4`;
      conditions.push(or(strictMatch, fuzzyMatch));
    }

    // ===== ARRAYS (types, traits, keywords, classes, talents) =====
    // Use ARRAY[...] construction with explicit ::text[] cast to avoid pg type inference issues
    if (filters.types && filters.types.length > 0) {
      conditions.push(sql`${cards.types} && ARRAY[${sql.join(lc(filters.types).map(t => sql`${t}`), sql`, `)}]::text[]`);
    }
    // Slot / handedness subtypes: a second overlap ANDed with the one above
    // (equipment zone guard + 'off-hand' must not admit the off-hand companion allies).
    if (filters.subtypes && filters.subtypes.length > 0) {
      conditions.push(sql`${cards.types} && ARRAY[${sql.join(lc(filters.subtypes).map(t => sql`${t}`), sql`, `)}]::text[]`);
    }

    // Hero ages, OR-combined. 'adult' = hero and NOT young; 'young' = young in types.
    // adult OR young covers every hero.
    if (filters.heroAges && filters.heroAges.length > 0) {
      const ageConds: ReturnType<typeof sql>[] = [];
      if (filters.heroAges.includes('adult')) {
        ageConds.push(sql`(${cards.isHero} = true AND NOT ('young' = ANY(${cards.types})))`);
      }
      if (filters.heroAges.includes('young')) {
        ageConds.push(sql`('young' = ANY(${cards.types}))`);
      }
      if (ageConds.length > 0) {
        conditions.push(sql`(${sql.join(ageConds, sql` OR `)})`);
      }
    }

    if (filters.traits && filters.traits.length > 0) {
      conditions.push(sql`${cards.traits} && ARRAY[${sql.join(filters.traits.map(t => sql`${t}`), sql`, `)}]::text[]`);
    }

    if (filters.keywords && filters.keywords.length > 0) {
      // Parameterized keywords are stored WITH their value ("arcane barrier 1",
      // "amp x") — the base form must match every variant, so match exact OR
      // "<keyword> <value>" prefix. Exact overlap alone returns 0 for
      // "arcane barrier" and reads as "no such cards".
      conditions.push(or(...lc(filters.keywords).map((k) =>
        sql`EXISTS (SELECT 1 FROM unnest(${cards.keywords}) AS kw WHERE kw = ${k} OR kw LIKE ${`${k} %`})`,
      ))!);
    }

    // Hero specializations: keywords carry "<name> specialization" (Singularity →
    // "teklovossen specialization"; "dromai or fai specialization" names two).
    // A card is legal only for the hero whose full name IS <name> or starts with
    // <name> + " " / "," — so drop every specialization no name part matches.
    // (A heroLegal name sets the same rule further down, where it resolves.)
    if (filters.specializationHero) conditions.push(specializationCondition(filters.specializationHero));

    // Class and talent are both card affiliations. By default each constrains
    // independently (AND). With classTalentUnion set (the search UI), they OR
    // into a single affiliation set — a hero's pool is class ∪ talent ∪ generic,
    // so e.g. Generic + Lightning shows all generic cards AND all lightning cards.
    let classesOverlap = filters.classes && filters.classes.length > 0
      ? sql`${cards.classes} && ARRAY[${sql.join(lc(filters.classes).map(t => sql`${t}`), sql`, `)}]::text[]`
      : null;
    // genericTalentless: the generic leg only matches talent-free cards, so
    // talented generics (e.g. Light Generic) need their talent explicitly
    // selected. Other classes in the selection keep their full (talented) pool.
    if (filters.genericTalentless && filters.classes && lc(filters.classes).includes('generic')) {
      const otherClasses = lc(filters.classes).filter(c => c !== 'generic');
      const genericLeg = sql`(${cards.classes} && ARRAY['generic']::text[] AND COALESCE(cardinality(${cards.talents}), 0) = 0)`;
      classesOverlap = otherClasses.length > 0
        ? sql`(${cards.classes} && ARRAY[${sql.join(otherClasses.map(t => sql`${t}`), sql`, `)}]::text[] OR ${genericLeg})`
        : genericLeg;
    }
    const talentsOverlap = filters.talents && filters.talents.length > 0
      ? sql`${cards.talents} && ARRAY[${sql.join(lc(filters.talents).map(t => sql`${t}`), sql`, `)}]::text[]`
      : null;

    if (filters.classTalentUnion && classesOverlap && talentsOverlap) {
      conditions.push(or(classesOverlap, talentsOverlap)!);
    } else {
      if (classesOverlap) conditions.push(classesOverlap);
      if (talentsOverlap) conditions.push(talentsOverlap);
    }

    if (filters.classesNot && filters.classesNot.length > 0) {
      conditions.push(sql`NOT (${cards.classes} && ARRAY[${sql.join(lc(filters.classesNot).map(t => sql`${t}`), sql`, `)}]::text[])`);
    }

    // Talentless: cards with no talent — playable by ANY hero of the class
    // (talented cards are a subset for heroes sharing the talent). NULL or empty.
    if (filters.talentless) {
      conditions.push(sql`COALESCE(cardinality(${cards.talents}), 0) = 0`);
    }

    if (filters.talentsAll && filters.talentsAll.length > 0) {
      // All talents must be present (contains operator @>)
      conditions.push(sql`${cards.talents} @> ARRAY[${sql.join(lc(filters.talentsAll).map(t => sql`${t}`), sql`, `)}]::text[]`);
    }

    if (filters.talentsNot && filters.talentsNot.length > 0) {
      // Exclude cards with these talents
      conditions.push(sql`NOT (${cards.talents} && ARRAY[${sql.join(lc(filters.talentsNot).map(t => sql`${t}`), sql`, `)}]::text[])`);
    }

    if (filters.color) {
      conditions.push(eq(cards.color, filters.color.toLowerCase()));
    }

    if (filters.colors && filters.colors.length > 0) {
      conditions.push(inArray(cards.color, lc(filters.colors)));
    }

    // ===== STATS =====
    if (filters.power !== undefined) {
      if (Array.isArray(filters.power)) {
        conditions.push(inArray(cards.power, filters.power));
      } else if (filters.power === null) {
        conditions.push(sql`${cards.power} IS NULL`);
      } else {
        conditions.push(eq(cards.power, filters.power));
      }
    }

    if (filters.powerMin !== undefined) {
      conditions.push(gte(cards.power, filters.powerMin));
    }

    if (filters.powerMax !== undefined) {
      conditions.push(lte(cards.power, filters.powerMax));
    }

    if (filters.powerNot && filters.powerNot.length > 0) {
      conditions.push(or(isNull(cards.power), notInArray(cards.power, filters.powerNot))!);
    }

    if (filters.cost !== undefined) {
      if (Array.isArray(filters.cost)) {
        conditions.push(inArray(cards.cost, filters.cost));
      } else if (filters.cost === null) {
        conditions.push(sql`${cards.cost} IS NULL`);
      } else {
        conditions.push(eq(cards.cost, filters.cost));
      }
    }

    if (filters.costs && filters.costs.length > 0) {
      conditions.push(inArray(cards.cost, filters.costs));
    }

    if (filters.costMin !== undefined) {
      conditions.push(gte(cards.cost, filters.costMin));
    }

    if (filters.costMax !== undefined) {
      conditions.push(lte(cards.cost, filters.costMax));
    }

    if (filters.costNot && filters.costNot.length > 0) {
      conditions.push(or(isNull(cards.cost), notInArray(cards.cost, filters.costNot))!);
    }

    if (filters.defense !== undefined) {
      if (Array.isArray(filters.defense)) {
        conditions.push(inArray(cards.defense, filters.defense));
      } else if (filters.defense === null) {
        conditions.push(sql`${cards.defense} IS NULL`);
      } else {
        conditions.push(eq(cards.defense, filters.defense));
      }
    }

    if (filters.defenseMin !== undefined) {
      conditions.push(gte(cards.defense, filters.defenseMin));
    }

    if (filters.defenseMax !== undefined) {
      conditions.push(lte(cards.defense, filters.defenseMax));
    }

    if (filters.defenseNot && filters.defenseNot.length > 0) {
      conditions.push(or(isNull(cards.defense), notInArray(cards.defense, filters.defenseNot))!);
    }

    if (filters.arcane !== undefined) {
      if (Array.isArray(filters.arcane)) {
        conditions.push(inArray(cards.arcane, filters.arcane));
      } else if (filters.arcane === null) {
        conditions.push(sql`${cards.arcane} IS NULL`);
      } else {
        conditions.push(eq(cards.arcane, filters.arcane));
      }
    }

    if (filters.arcaneMin !== undefined) {
      conditions.push(gte(cards.arcane, filters.arcaneMin));
    }

    if (filters.arcaneMax !== undefined) {
      conditions.push(lte(cards.arcane, filters.arcaneMax));
    }

    if (filters.arcaneNot && filters.arcaneNot.length > 0) {
      conditions.push(or(isNull(cards.arcane), notInArray(cards.arcane, filters.arcaneNot))!);
    }

    if (filters.health !== undefined) {
      if (Array.isArray(filters.health)) {
        conditions.push(inArray(cards.health, filters.health));
      } else if (filters.health === null) {
        conditions.push(sql`${cards.health} IS NULL`);
      } else {
        conditions.push(eq(cards.health, filters.health));
      }
    }

    if (filters.healthMin !== undefined) {
      conditions.push(gte(cards.health, filters.healthMin));
    }

    if (filters.healthMax !== undefined) {
      conditions.push(lte(cards.health, filters.healthMax));
    }

    if (filters.healthNot && filters.healthNot.length > 0) {
      conditions.push(or(isNull(cards.health), notInArray(cards.health, filters.healthNot))!);
    }

    if (filters.pitch !== undefined) {
      if (Array.isArray(filters.pitch)) {
        conditions.push(inArray(cards.pitch, filters.pitch));
      } else if (filters.pitch === null) {
        conditions.push(sql`${cards.pitch} IS NULL`);
      } else {
        conditions.push(eq(cards.pitch, filters.pitch));
      }
    }

    // ===== PRINTING ATTRIBUTES =====
    if (filters.sets && filters.sets.length > 0) {
      conditions.push(inArray(printings.set, filters.sets.map((s) => s.toLowerCase())));
    }

    if (filters.tcgGroupIds && filters.tcgGroupIds.length > 0) {
      conditions.push(inArray(printings.tcgGroupId, filters.tcgGroupIds));
    }

    if (filters.editions && filters.editions.length > 0) {
      conditions.push(inArray(printings.edition, filters.editions.map((e) => e.toLowerCase())));
    }

    if (filters.foilings && filters.foilings.length > 0) {
      // Players pick Marvel and EA from the same list as the foilings, but they
      // are stored as a rarity and a flag — one OR'd group.
      const wanted = lc(filters.foilings);
      const codes = wanted.filter((f) => f !== 'marvel' && f !== 'ea');
      conditions.push(or(
        codes.length ? inArray(printings.foiling, codes) : undefined,
        wanted.includes('marvel') ? eq(printings.rarity, 'v') : undefined,
        wanted.includes('ea') ? eq(printings.isExtendedArt, true) : undefined,
      ));
    }

    if (filters.rarities && filters.rarities.length > 0) {
      conditions.push(inArray(printings.rarity, filters.rarities.map((r) => r.toLowerCase())));
    }

    if (filters.languages && filters.languages.length > 0) {
      conditions.push(inArray(printings.language, filters.languages.map((l) => l.toLowerCase())));
    }

    if (filters.facetTags && filters.facetTags.length > 0) {
      const arr = sql`ARRAY[${sql.join(filters.facetTags.map((t) => sql`${t}`), sql`, `)}]::text[]`;
      const viewer = filters.facetTagsViewerId;
      // ALL → contains (@>): card must have every tag. ANY (default) → overlap (&&).
      // With a viewer, that user's OWN votes count as live for them ("personal
      // truth", even below the community threshold) — merged into the match.
      if (filters.facetTagsMode === 'all') {
        conditions.push(
          viewer
            ? sql`${arr} <@ (${cards.facetTags} || COALESCE((SELECT array_agg(v.tag) FROM ${cardFacetTagVotes} v WHERE v.card_unique_id = ${cards.cardUniqueId} AND v.user_id = ${viewer}), ARRAY[]::text[]))`
            : sql`${cards.facetTags} @> ${arr}`,
        );
      } else {
        conditions.push(
          viewer
            ? sql`(${cards.facetTags} && ${arr} OR EXISTS (SELECT 1 FROM ${cardFacetTagVotes} v WHERE v.card_unique_id = ${cards.cardUniqueId} AND v.user_id = ${viewer} AND v.tag = ANY(${arr})))`
            : sql`${cards.facetTags} && ${arr}`,
        );
      }
    }

    if (filters.artists && filters.artists.length > 0) {
      // Artists are stored lowercase; lowercase the input so "Carlos Cruchaga"
      // finds "carlos cruchaga". (The old raw-array interpolation `&& ${array}`
      // also produced invalid SQL — this filter errored on every call.)
      conditions.push(sql`${printings.artists} && ARRAY[${sql.join(lc(filters.artists).map((a) => sql`${a}`), sql`, `)}]::text[]`);
    }

    // ===== PRICE FILTERS =====
    const priceField = {
      tcg_low: printings.tcgLow,
      tcg_mid: printings.tcgMid,
      tcg_high: printings.tcgHigh,
      tcg_market: printings.tcgMarket,
    }[filters.priceField || 'tcg_market'];

    if (filters.priceMin !== undefined || filters.priceMax !== undefined) {
      conditions.push(sql`${priceField} IS NOT NULL AND ${priceField} > 0`);

      if (filters.priceMin !== undefined) {
        conditions.push(sql`${priceField} >= ${filters.priceMin}`);
      }

      if (filters.priceMax !== undefined) {
        conditions.push(sql`${priceField} <= ${filters.priceMax}`);
      }
    }

    if (filters.hasPricing !== undefined) {
      conditions.push(eq(printings.hasPrice, filters.hasPricing));
    }

    if (filters.hasProductId !== undefined) {
      if (filters.hasProductId) {
        conditions.push(sql`${printings.tcgplayerProductId} IS NOT NULL`);
      } else {
        conditions.push(sql`${printings.tcgplayerProductId} IS NULL`);
      }
    }

    // ===== BOOLEAN FLAGS - TYPE =====
    if (filters.isAction !== undefined) conditions.push(eq(cards.isAction, filters.isAction));
    if (filters.isAttack !== undefined) conditions.push(eq(cards.isAttack, filters.isAttack));
    if (filters.isDefenseReaction !== undefined)
      conditions.push(eq(cards.isDefenseReaction, filters.isDefenseReaction));
    if (filters.isInstant !== undefined) conditions.push(eq(cards.isInstant, filters.isInstant));
    if (filters.isEquipment !== undefined) conditions.push(eq(cards.isEquipment, filters.isEquipment));
    if (filters.isWeapon !== undefined) conditions.push(eq(cards.isWeapon, filters.isWeapon));
    if (filters.isHero !== undefined) conditions.push(eq(cards.isHero, filters.isHero));

    // ===== BOOLEAN FLAGS - CLASS =====
    if (filters.isGeneric !== undefined) conditions.push(eq(cards.isGeneric, filters.isGeneric));
    if (filters.isBrute !== undefined) conditions.push(eq(cards.isBrute, filters.isBrute));
    if (filters.isGuardian !== undefined) conditions.push(eq(cards.isGuardian, filters.isGuardian));
    if (filters.isMechanologist !== undefined)
      conditions.push(eq(cards.isMechanologist, filters.isMechanologist));
    if (filters.isRanger !== undefined) conditions.push(eq(cards.isRanger, filters.isRanger));
    if (filters.isRuneblade !== undefined) conditions.push(eq(cards.isRuneblade, filters.isRuneblade));
    if (filters.isWarrior !== undefined) conditions.push(eq(cards.isWarrior, filters.isWarrior));
    if (filters.isNinja !== undefined) conditions.push(eq(cards.isNinja, filters.isNinja));
    if (filters.isWizard !== undefined) conditions.push(eq(cards.isWizard, filters.isWizard));
    if (filters.isNecromancer !== undefined)
      conditions.push(eq(cards.isNecromancer, filters.isNecromancer));

    // ===== BOOLEAN FLAGS - TALENT =====
    if (filters.hasChaos !== undefined) conditions.push(eq(cards.hasChaos, filters.hasChaos));
    if (filters.hasLight !== undefined) conditions.push(eq(cards.hasLight, filters.hasLight));
    if (filters.hasRoyal !== undefined) conditions.push(eq(cards.hasRoyal, filters.hasRoyal));
    if (filters.hasDraconic !== undefined) conditions.push(eq(cards.hasDraconic, filters.hasDraconic));
    if (filters.hasLightning !== undefined) conditions.push(eq(cards.hasLightning, filters.hasLightning));
    if (filters.hasShadow !== undefined) conditions.push(eq(cards.hasShadow, filters.hasShadow));
    if (filters.hasEarth !== undefined) conditions.push(eq(cards.hasEarth, filters.hasEarth));
    if (filters.hasMystic !== undefined) conditions.push(eq(cards.hasMystic, filters.hasMystic));
    if (filters.hasRevered !== undefined) conditions.push(eq(cards.hasRevered, filters.hasRevered));
    if (filters.hasIce !== undefined) conditions.push(eq(cards.hasIce, filters.hasIce));
    if (filters.hasReviled !== undefined) conditions.push(eq(cards.hasReviled, filters.hasReviled));
    if (filters.hasPirate !== undefined) conditions.push(eq(cards.hasPirate, filters.hasPirate));
    if (filters.hasElemental !== undefined) conditions.push(eq(cards.hasElemental, filters.hasElemental));

    // ===== COMBINATION FLAGS =====
    if (filters.isGenericOnly !== undefined)
      conditions.push(eq(cards.isGenericOnly, filters.isGenericOnly));
    if (filters.hasClassAndTalent !== undefined)
      conditions.push(eq(cards.hasClassAndTalent, filters.hasClassAndTalent));
    if (filters.hasClassOnly !== undefined)
      conditions.push(eq(cards.hasClassOnly, filters.hasClassOnly));
    if (filters.hasTalentOnly !== undefined)
      conditions.push(eq(cards.hasTalentOnly, filters.hasTalentOnly));

    // ===== EDITION/FOILING/RARITY FLAGS =====
    if (filters.isFirstEdition !== undefined)
      conditions.push(eq(printings.isFirstEdition, filters.isFirstEdition));
    if (filters.isUnlimited !== undefined)
      conditions.push(eq(printings.isUnlimited, filters.isUnlimited));
    if (filters.isNormalEdition !== undefined)
      conditions.push(eq(printings.isNormalEdition, filters.isNormalEdition));
    if (filters.isNormalFoil !== undefined)
      conditions.push(eq(printings.isNormalFoil, filters.isNormalFoil));
    if (filters.isRainbowFoil !== undefined)
      conditions.push(eq(printings.isRainbowFoil, filters.isRainbowFoil));
    if (filters.isColdFoil !== undefined)
      conditions.push(eq(printings.isColdFoil, filters.isColdFoil));
    if (filters.isExtendedArt !== undefined)
      conditions.push(eq(printings.isExtendedArt, filters.isExtendedArt));
    if (filters.isCommon !== undefined) conditions.push(eq(printings.isCommon, filters.isCommon));
    if (filters.isRare !== undefined) conditions.push(eq(printings.isRare, filters.isRare));
    if (filters.isSuperRare !== undefined)
      conditions.push(eq(printings.isSuperRare, filters.isSuperRare));
    if (filters.isMajestic !== undefined)
      conditions.push(eq(printings.isMajestic, filters.isMajestic));
    if (filters.isLegendary !== undefined)
      conditions.push(eq(printings.isLegendary, filters.isLegendary));
    if (filters.isFabled !== undefined) conditions.push(eq(printings.isFabled, filters.isFabled));
    if (filters.isPromo !== undefined) conditions.push(eq(printings.isPromo, filters.isPromo));

    // ===== PRICE CATEGORY FLAGS =====
    if (filters.isBudget !== undefined) conditions.push(eq(printings.isBudget, filters.isBudget));
    if (filters.isUnder5 !== undefined) conditions.push(eq(printings.isUnder5, filters.isUnder5));
    if (filters.isUnder10 !== undefined) conditions.push(eq(printings.isUnder10, filters.isUnder10));
    if (filters.isUnder25 !== undefined) conditions.push(eq(printings.isUnder25, filters.isUnder25));
    if (filters.isUnder50 !== undefined) conditions.push(eq(printings.isUnder50, filters.isUnder50));
    if (filters.isUnder100 !== undefined) conditions.push(eq(printings.isUnder100, filters.isUnder100));
    if (filters.isExpensive !== undefined)
      conditions.push(eq(printings.isExpensive, filters.isExpensive));
    if (filters.isPremium !== undefined) conditions.push(eq(printings.isPremium, filters.isPremium));

    // ===== FORMAT LEGALITY =====
    if (filters.format) {
      const legalField = {
        blitz: cards.blitzLegal,
        cc: cards.ccLegal,
        future_cc: cards.ccLegal,
        commoner: cards.commonerLegal,
        ll: cards.llLegal,
        silver_age: cards.silverAgeLegal,
      }[filters.format];

      if (filters.format === 'cc' || filters.format === 'future_cc') {
        // CC = today's CC pool plus every card from a not-yet-released set (the
        // feed only flips cc_legal on release) — spoilers are CC-legal site-wide
        // and Talishar validates at play time. A young hero is never CC.
        // Bans/suspensions below are CC's.
        conditions.push(or(
          eq(cards.ccLegal, true),
          and(isFutureReleaseCard(cards.cardUniqueId), sql`NOT ('young' = ANY(${cards.types}))`),
        )!);
      } else if (filters.format === 'silver_age') {
        // Silver Age also takes spoiler-season cards that would be Silver Age
        // legal (owner call 2026-11-28); Talishar / Cintari validate at play
        // time. Bans below are Silver Age's.
        conditions.push(or(
          eq(cards.silverAgeLegal, true),
          isFutureSilverAgeCard(cards.cardUniqueId, cards.types),
        )!);
      } else if (legalField) {
        conditions.push(eq(legalField, true));
      }

      // Exclude banned unless explicitly included.
      // Source of truth is the `banned_cards` registry (managed via the admin
      // UI at /admin/banned-cards). The `cards.{format}_banned` columns are a
      // vestigial denormalized cache; the registry is queried directly so admin
      // toggles take effect immediately. See lib/services/postgres/banned-cards.
      if (!filters.includeBanned) {
        const registryFormat = {
          blitz: 'blitz',
          cc: 'classic_constructed',
          future_cc: 'classic_constructed',
          commoner: 'commoner',
          ll: 'living_legend',
          silver_age: 'silver_age',
        }[filters.format];
        if (registryFormat) {
          conditions.push(sql`NOT EXISTS (
            SELECT 1 FROM ${bannedCards}
            WHERE ${bannedCards.cardUniqueId} = ${cards.cardUniqueId}
              AND ${bannedCards.format} = ${registryFormat}
              AND ${bannedCards.restrictionType} = 'banned'
              AND ${bannedCards.statusActive} = true
          )`);
        }
      }

      // Exclude suspended unless explicitly included
      if (!filters.includeSuspended) {
        const suspendedField = {
          blitz: cards.blitzSuspended,
          cc: cards.ccSuspended,
          future_cc: cards.ccSuspended,
          commoner: cards.commonerSuspended,
          ll: sql`false`, // LL doesn't have suspended
          silver_age: cards.silverAgeSuspended,
        }[filters.format];
        if (suspendedField) {
          conditions.push(eq(suspendedField, false));
        }
      }
    }

    // ===== HERO LEGAL FILTERING =====
    // When heroLegal is set without precise-mode fields, resolve the hero name
    // to its classes/talents/essences so the precise check below applies. Keeps
    // direct service callers (getPrintingsForHero, getDeckBuildingCards) and
    // MCP-translated calls on the same semantics.
    if (filters.heroLegal && filters.heroClasses === undefined && filters.heroTalents === undefined) {
      const names = Array.isArray(filters.heroLegal) ? filters.heroLegal : [filters.heroLegal];
      const allClasses = new Set<string>();
      const allTalents = new Set<string>();
      const allEssences = new Set<string>();
      let anyResolved = false;
      for (const name of names) {
        const info = getHeroInfo(name);
        if (info) {
          anyResolved = true;
          info.classes.forEach(c => allClasses.add(c.toLowerCase()));
          info.talents.forEach(t => allTalents.add(t.toLowerCase()));
          (info.essences ?? []).forEach(e => allEssences.add(e.toLowerCase()));
        }
      }
      if (anyResolved) {
        filters = {
          ...filters,
          heroClasses: [...allClasses],
          heroTalents: [...allTalents],
          heroEssences: [...allEssences, ...(filters.heroEssences || []).map(e => e.toLowerCase())],
          heroLegal: undefined,
        };
        // One named hero → its specialization rule too (Huxley is class-legal
        // for Spark of Genius, a Dash specialization). Several heroes at once
        // can't share one name, so the rule is skipped for them.
        const specName = names.length === 1 ? heroSpecializationName(names[0]) : null;
        if (specName && !filters.specializationHero) conditions.push(specializationCondition(specName));
      }
    }

    // Precise mode: card.classes ⊆ heroClasses AND card.talents ⊆ heroTalents
    //
    // A card is legal for a hero only when the hero satisfies ALL of the card's requirements:
    //   Kayo (brute)           → generic + brute cards (no talent cards)
    //   Dorinthea (warrior)    → generic + warrior cards (NOT light-warrior)
    //   Boltyn (warrior+light) → generic + warrior + light + light-warrior
    //   Prism (illusionist+light) → generic + illusionist + light + light-illusionist (NOT light-warrior)
    if (filters.heroClasses !== undefined || filters.heroTalents !== undefined) {
      const heroClasses = (filters.heroClasses || []).map(c => c.toLowerCase());
      const heroTalents = (filters.heroTalents || []).map(t => t.toLowerCase());

      // card.classes must be ⊆ hero's classes (empty card classes = no class restriction = always ok)
      // 'generic' is always implicitly allowed — generic cards (classes = ['generic']) are playable by any hero
      // heroTalents and heroEssences are also included because some cards store their talent/essence element
      // in the classes column (e.g. classes=['lightning'] for an essence-of-lightning card)
      const heroEssences = (filters.heroEssences || []).map(e => e.toLowerCase());
      const allowedClasses = [...new Set(['generic', ...heroClasses, ...heroTalents, ...heroEssences])];
      // Two kinds of multi-class card (CR 1.1.3b / 2.14.1b), told apart by the
      // printed type box, which cards.type_text preserves:
      //   - "Pirate Necromancer Action" (no slash) is ONE supertype set: the hero
      //     needs every class — subset (<@). Malice (Necromancer) can't play it;
      //     Gravy Bones (Pirate Necromancer) can.
      //   - "Brute / Guardian Instant" is a HYBRID: legal if either set fits the
      //     hero — overlap (&&). A Guardian may play it.
      // A plain overlap here let every Pirate Necromancer card into a
      // Necromancer-only pool; a plain subset would wrongly drop the hybrids.
      const allowedSql = (list: string[]) => sql`ARRAY[${sql.join(list.map(c => sql`${c}`), sql`, `)}]::text[]`;
      const allowed = heroClasses.length > 0 ? allowedSql(allowedClasses) : sql`ARRAY['generic']::text[]`;
      const classCheck = sql`(${cards.classes} IS NULL OR ${cards.classes} = '{}' OR CASE WHEN ${cards.typeText} LIKE '% / %' THEN ${cards.classes} && ${allowed} ELSE ${cards.classes} <@ ${allowed} END)`;

      // card.talents must be ⊆ hero's talents (empty card talents = no talent restriction = always ok)
      // heroEssences are included so that elemental heroes (whose lightning/earth/ice access comes from
      // "essence of X" keywords rather than a standard talent field) can play talent-tagged cards like
      // Channel Lightning Valley which has talents=['lightning'] but is legal for any lightning-essence hero.
      const allowedTalents = [...new Set([...heroTalents, ...heroEssences])];
      const talentCheck = allowedTalents.length > 0
        ? sql`(${cards.talents} IS NULL OR ${cards.talents} = '{}' OR ${cards.talents} <@ ARRAY[${sql.join(allowedTalents.map(t => sql`${t}`), sql`, `)}]::text[])`
        : sql`(${cards.talents} IS NULL OR ${cards.talents} = '{}')`;

      conditions.push(and(classCheck, talentCheck));
    }
    // Legacy mode: OR-based matching (used by getPrintingsForHero / getDeckBuildingCards)
    else if (filters.heroLegal) {
      const heroValues = Array.isArray(filters.heroLegal)
        ? filters.heroLegal.map(v => v.toLowerCase())
        : [filters.heroLegal.toLowerCase()];

      const classOrTalentConditions = heroValues.flatMap(v => [
        sql`${cards.classes} && ARRAY[${v}]::text[]`,
        sql`${cards.talents} && ARRAY[${v}]::text[]`,
      ]);

      conditions.push(or(eq(cards.isGenericOnly, true), ...classOrTalentConditions));
    }

    if (filters.excludeClasses && filters.excludeClasses.length > 0) {
      conditions.push(sql`NOT (${cards.classes} && ${lc(filters.excludeClasses)})`);
    }

    if (filters.excludeTalents && filters.excludeTalents.length > 0) {
      conditions.push(sql`NOT (${cards.talents} && ${lc(filters.excludeTalents)})`);
    }

    // ===== NEGATION FILTERS =====
    if (filters.colorNot && filters.colorNot.length > 0) {
      conditions.push(notInArray(cards.color, lc(filters.colorNot)));
    }

    if (filters.raritiesNot && filters.raritiesNot.length > 0) {
      conditions.push(notInArray(printings.rarity, lc(filters.raritiesNot)));
    }

    if (filters.setsNot && filters.setsNot.length > 0) {
      conditions.push(notInArray(printings.set, filters.setsNot.map((s) => s.toLowerCase())));
    }

    if (filters.foilingsNot && filters.foilingsNot.length > 0) {
      conditions.push(notInArray(printings.foiling, lc(filters.foilingsNot)));
    }

    if (filters.editionsNot && filters.editionsNot.length > 0) {
      conditions.push(notInArray(printings.edition, lc(filters.editionsNot)));
    }

    if (filters.typesNot && filters.typesNot.length > 0) {
      conditions.push(sql`NOT (${cards.types} && ARRAY[${sql.join(lc(filters.typesNot).map(t => sql`${t}`), sql`, `)}]::text[])`);
    }

    if (filters.keywordsNot && filters.keywordsNot.length > 0) {
      // Variant-aware like the positive filter above. (The old raw-array
      // interpolation `&& ${array}` also produced invalid SQL — this path
      // errored on every call.)
      for (const k of lc(filters.keywordsNot)) {
        conditions.push(sql`NOT EXISTS (SELECT 1 FROM unnest(${cards.keywords}) AS kw WHERE kw = ${k} OR kw LIKE ${`${k} %`})`);
      }
    }

    if (filters.textNot) {
      conditions.push(sql`${cards.text} NOT ILIKE ${`%${filters.textNot}%`}`);
    }

    return conditions;
  }

  /**
   * Canonical printing-order cascade — orders the PRINTINGS of a card once the
   * primary sort has found the right cards. Mirrors lib/fab-constants
   * sortPrintings: English → gold foils last (tournament prizes) → Marvels
   * last globally (chase cards; a card whose only main-set printing is the
   * Marvel must default to its regular printing from a later product) →
   * curated sets.display_order (live JOIN — admin reorders apply immediately)
   * → edition (unlimited-first where flagged) →
   * foiling (NF → RF → CF) → price → printing_id. Queries using this MUST
   * leftJoin(sets, eq(sets.code, printings.set)).
   */
  private canonicalPrintingOrder(): any[] {
    return [
      // Language-major: en → fr → ja → all others alphabetically by code
      sql`CASE ${printings.language} WHEN 'en' THEN 0 WHEN 'fr' THEN 1 WHEN 'ja' THEN 2 ELSE 3 END`,
      printings.language,
      sql`CASE WHEN ${printings.foiling} = 'g' THEN 1 ELSE 0 END`,
      sql`CASE WHEN ${printings.rarity} = 'v' THEN 1 ELSE 0 END`,
      sql`COALESCE(${sets.displayOrder}, 2147483647)`,
      sql`CASE WHEN COALESCE(${sets.unlimitedBeforeFirst}, false)
            THEN CASE ${printings.edition} WHEN 'u' THEN 0 WHEN 'a' THEN 1 WHEN 'f' THEN 2 ELSE 3 END
            ELSE CASE ${printings.edition} WHEN 'a' THEN 0 WHEN 'f' THEN 1 WHEN 'u' THEN 2 ELSE 3 END
          END`,
      sql`CASE ${printings.foiling} WHEN 's' THEN 0 WHEN 'n' THEN 0 WHEN 'r' THEN 1 WHEN 'c' THEN 2 WHEN 'g' THEN 3 ELSE 0 END`,
      sql`${printings.tcgLow} ASC NULLS LAST`,
      printings.printingId,
    ];
  }

  /**
   * Build ORDER BY clause from options. The user's choice (or name relevance)
   * finds the right CARDS; the canonical cascade is appended as the trailing
   * tiebreak so each card's PRINTINGS always list in canonical order.
   */
  private buildOrderBy(options?: PrintingsSearchOptions, priceField?: string, filters?: PrintingsSearchFilters): any[] {
    return [...this.buildPrimaryOrderBy(options, priceField, filters), ...this.canonicalPrintingOrder()];
  }

  // ── Shared sort-rank expressions (used by both flat and grouped builders) ──

  /** Edition rank: Alpha → First → Unlimited → Normal (unknown last). */
  private editionRank(col: any): any {
    return sql`CASE ${col} WHEN 'a' THEN 1 WHEN 'f' THEN 2 WHEN 'u' THEN 3 WHEN 'n' THEN 4 ELSE 5 END`;
  }

  /** Canonical foiling rank: non-foil → rainbow → cold → gold (unknown last). */
  private foilingRank(col: any): any {
    return sql`CASE ${col} WHEN 's' THEN 0 WHEN 'n' THEN 0 WHEN 'r' THEN 1 WHEN 'c' THEN 2 WHEN 'g' THEN 3 ELSE 4 END`;
  }

  /** Rarity rank per RARITY_SORT_ORDER (Promo → Fabled → … → Token); unknown codes last. */
  private rarityRank(col: any): any {
    return rarityRank(col);
  }

  /**
   * Pitch-color rank. Always evaluated ASC by the caller so non-pitch cards
   * (color='') stay last in both directions: asc = red→yellow→blue,
   * desc = blue→yellow→red.
   */
  private colorPitchRank(col: any, sortOrder?: string): any {
    return sortOrder === 'desc'
      ? sql`CASE ${col} WHEN 'blue' THEN 1 WHEN 'yellow' THEN 2 WHEN 'red' THEN 3 ELSE 4 END`
      : sql`CASE ${col} WHEN 'red' THEN 1 WHEN 'yellow' THEN 2 WHEN 'blue' THEN 3 ELSE 4 END`;
  }

  private buildPrimaryOrderBy(options?: PrintingsSearchOptions, priceField?: string, filters?: PrintingsSearchFilters): any[] {
    const sortBy = options?.sortBy || 'name';
    const sortOrder = options?.sortOrder || 'asc';

    const orderFn = sortOrder === 'desc' ? desc : asc;

    switch (sortBy) {
      case 'name': {
        // Use word_similarity for sorting so split cards (e.g. "Comet Storm // Shock") rank
        // correctly when searching a single face name (e.g. "shock"). word_similarity finds the
        // best word-level match within the full name, unlike <-> which compares full strings.
        if (filters?.name && !filters.exact) {
          const normalizedName = filters.name.replace(/[\u2018\u2019\u0027\u0060]/g, "'").toLowerCase().trim();
          return [desc(sql`word_similarity(${normalizedName}, ${cards.name})`), orderFn(cards.name), asc(this.colorPitchRank(cards.color))];
        }
        if (filters?.searchableText) {
          const normalizedQuery = filters.searchableText.replace(/[\u2018\u2019\u0027\u0060]/g, "'").toLowerCase().trim();
          return [desc(sql`word_similarity(${normalizedQuery}, ${cards.name})`), orderFn(cards.name), asc(this.colorPitchRank(cards.color))];
        }
        // Pitch tiebreak (red→yellow→blue) keeps same-named cards across pitches
        // in canonical order instead of falling through to the price tiebreak.
        return [orderFn(cards.name), asc(this.colorPitchRank(cards.color))];
      }
      case 'relevance': {
        if (filters?.name && !filters.exact) {
          const normalizedName = filters.name.replace(/[\u2018\u2019\u0027\u0060]/g, "'").toLowerCase().trim();
          return [desc(sql`word_similarity(${normalizedName}, ${cards.name})`)];
        }
        if (filters?.searchableText) {
          const normalizedQuery = filters.searchableText.replace(/[\u2018\u2019\u0027\u0060]/g, "'").toLowerCase().trim();
          return [desc(sql`word_similarity(${normalizedQuery}, ${cards.name})`)];
        }
        return [orderFn(cards.name)];
      }
      case 'price': {
        const priceColMap: Record<string, any> = {
          tcg_low:    printings.tcgLow,
          tcg_mid:    printings.tcgMid,
          tcg_high:   printings.tcgHigh,
          tcg_market: printings.tcgMarket,
        };
        const priceCol = priceColMap[priceField || 'tcg_market'] ?? printings.tcgMarket;
        return [orderFn(priceCol), orderFn(cards.name)];
      }
      case 'power':
        return [orderFn(cards.power), orderFn(cards.name)];
      case 'cost':
        return [orderFn(cards.cost), orderFn(cards.name)];
      case 'defense':
        return [orderFn(cards.defense), orderFn(cards.name)];
      // Release order (oldest set first), then collector number within the set.
      case 'set':
        return [
          orderFn(sql`COALESCE(${sets.releaseOrder}, 2147483647)`),
          orderFn(printings.collectorNumber),
          orderFn(cards.name),
        ];
      case 'rarity':
        return [orderFn(this.rarityRank(printings.rarity)), orderFn(cards.name)];
      case 'collector_number':
        return [orderFn(printings.collectorNumber), orderFn(cards.name)];
      // Pitch order; non-pitch (color='') always last in BOTH directions.
      case 'color':
        return [asc(this.colorPitchRank(cards.color, sortOrder)), asc(cards.name)];
      // Canonical foiling order: non-foil → rainbow → cold → gold.
      case 'foiling':
        return [orderFn(this.foilingRank(printings.foiling)), orderFn(cards.name)];
      // Alpha → First → Unlimited → Normal, then set release order, then collector number.
      case 'edition':
        return [
          orderFn(this.editionRank(printings.edition)),
          orderFn(sql`COALESCE(${sets.releaseOrder}, 2147483647)`),
          orderFn(printings.collectorNumber),
          orderFn(cards.name),
        ];
      default:
        return [orderFn(cards.name), asc(this.colorPitchRank(cards.color))];
    }
  }

  /**
   * Map database row to PrintingDTO
   */
  private mapToPrintingDTO(row: any): PrintingDTO {
    return {
      _id: row.printingId,
      printing_id: row.printingId,
      card_unique_id: row.cardUniqueId,
      name: row.displayName || row.name,
      text: row.text || '',
      type_text: row.typeText || '',
      type_text_display: row.typeTextDisplay || '',
      color: row.color || '',
      types: row.types || [],
      traits: row.traits || [],
      keywords: row.keywords || [],
      keywords_display: row.keywordsDisplay || [],
      abilities: row.abilities || [],
      text_keywords: [], // Not stored separately in PostgreSQL
      searchable_text: row.searchableText || '',
      facet_tags: row.facetTags || [],
      classes: row.classes || [],
      talents: row.talents || [],
      power: row.power ?? null,
      cost: row.cost ?? null,
      defense: row.defense ?? null,
      arcane: row.arcane ?? null,
      pitch: row.pitch ?? null,
      health: row.health ?? null,
      intelligence: row.intelligence ?? null,
      power_text: row.powerText || '',
      cost_text: row.costText || '',
      defense_text: row.defenseText || '',
      arcane_text: row.arcaneText || '',
      pitch_text: row.pitchText || '',
      collector_number: row.collectorNumber || '',
      set: row.set,
      edition: row.edition,
      foiling: row.foiling,
      rarity: row.rarity,
      language: row.language || 'en',
      artists: row.artists || [],
      tcg_low: row.tcgLow ?? null,
      tcg_mid: row.tcgMid ?? null,
      tcg_high: row.tcgHigh ?? null,
      tcg_market: row.tcgMarket ?? null,
      price_updated_at: row.priceUpdatedAt,
      is_action: row.isAction || false,
      is_attack: row.isAttack || false,
      is_defense_reaction: row.isDefenseReaction || false,
      is_instant: row.isInstant || false,
      is_equipment: row.isEquipment || false,
      is_weapon: row.isWeapon || false,
      is_hero: row.isHero || false,
      is_generic: row.isGeneric || false,
      is_brute: row.isBrute || false,
      is_guardian: row.isGuardian || false,
      is_mechanologist: row.isMechanologist || false,
      is_ranger: row.isRanger || false,
      is_runeblade: row.isRuneblade || false,
      is_warrior: row.isWarrior || false,
      is_ninja: row.isNinja || false,
      is_wizard: row.isWizard || false,
      is_necromancer: row.isNecromancer || false,
      has_chaos: row.hasChaos || false,
      has_light: row.hasLight || false,
      has_royal: row.hasRoyal || false,
      has_draconic: row.hasDraconic || false,
      has_lightning: row.hasLightning || false,
      has_shadow: row.hasShadow || false,
      has_earth: row.hasEarth || false,
      has_mystic: row.hasMystic || false,
      has_revered: row.hasRevered || false,
      has_ice: row.hasIce || false,
      has_reviled: row.hasReviled || false,
      has_pirate: row.hasPirate || false,
      has_elemental: row.hasElemental || false,
      is_generic_only: row.isGenericOnly || false,
      has_class_and_talent: row.hasClassAndTalent || false,
      has_class_only: row.hasClassOnly || false,
      has_talent_only: row.hasTalentOnly || false,
      is_first_edition: row.isFirstEdition || false,
      is_unlimited: row.isUnlimited || false,
      is_normal_edition: row.isNormalEdition || false,
      is_normal_foil: row.isNormalFoil || false,
      is_rainbow_foil: row.isRainbowFoil || false,
      is_cold_foil: row.isColdFoil || false,
      is_extended_art: row.isExtendedArt || false,
      art_variations: row.artVariations || [],
      foil_inset_top: row.foilInsetTop ?? null,
      foil_inset_right: row.foilInsetRight ?? null,
      foil_inset_bottom: row.foilInsetBottom ?? null,
      foil_inset_left: row.foilInsetLeft ?? null,
      foil_inset_round: row.foilInsetRound ?? null,
      is_common: row.isCommon || false,
      is_rare: row.isRare || false,
      is_super_rare: row.isSuperRare || false,
      is_majestic: row.isMajestic || false,
      is_legendary: row.isLegendary || false,
      is_fabled: row.isFabled || false,
      is_promo: row.isPromo || false,
      is_budget: row.isBudget || false,
      is_under_5: row.isUnder5 || false,
      is_under_10: row.isUnder10 || false,
      is_under_25: row.isUnder25 || false,
      is_under_50: row.isUnder50 || false,
      is_under_100: row.isUnder100 || false,
      is_expensive: row.isExpensive || false,
      is_premium: row.isPremium || false,
      blitz_legal: row.blitzLegal || false,
      cc_legal: row.ccLegal || false,
      future_release: row.futureRelease === true,
      future_silver_age: row.futureSilverAge === true,
      ...(row.ownedQuantity != null ? { owned_quantity: Number(row.ownedQuantity) } : {}),
      commoner_legal: row.commonerLegal || false,
      ll_legal: row.llLegal || false,
      silver_age_legal: row.silverAgeLegal || false,
      blitz_banned: row.blitzBanned || false,
      cc_banned: row.ccBanned || false,
      commoner_banned: row.commonerBanned || false,
      ll_banned: row.llBanned || false,
      silver_age_banned: row.silverAgeBanned || false,
      blitz_suspended: row.blitzSuspended || false,
      cc_suspended: row.ccSuspended || false,
      commoner_suspended: row.commonerSuspended || false,
      ll_restricted: row.llRestricted || false,
      silver_age_suspended: row.silverAgeSuspended || false,
      expansion_slot: row.expansionSlot || false,
      other_face_printing_id: row.otherFacePrintingId ?? null,
      is_front_face: row.isFrontFace ?? true,
      // filled by enrichOtherFaces() after pagination
      other_face_image_url: null,
      other_face_name: null,
      flavor_text: row.flavorText || '',
      image_url: row.imageUrl || '',
      tcgplayer_product_id: row.tcgplayerProductId,
      tcgplayer_url: row.tcgplayerUrl,
      tcg_group_id: row.tcgGroupId ?? null,
      tcg_group_name: row.tcgGroupName ?? null,
      created_at: row.cardCreatedAt || row.printingCreatedAt,
      printing_data: undefined, // Not stored in PostgreSQL
      // Present only on the grouped path (window count); undefined when flat.
      printing_count: row.printingCount ?? undefined,
    };
  }

  async listHeroCards(opts?: { legalIn?: HeroFormat }): AsyncResult<HeroLegalityRow[]> {
    try {
      if (opts?.legalIn && !HERO_FORMATS.includes(opts.legalIn)) {
        return { success: false, error: `Unknown format: ${opts.legalIn}` };
      }

      const FORMAT_TO_COLUMN: Record<HeroFormat, any> = {
        cc: cards.ccLegal,
        future_cc: cards.ccLegal, // widened below with the future-release predicate
        blitz: cards.blitzLegal,
        silver_age: cards.silverAgeLegal,
        commoner: cards.commonerLegal,
        ll: cards.llLegal,
      };

      const whereConditions = [sql`'hero' = ANY(${cards.types})`];
      // Starting heroes only: transform-hero BACK faces (e.g. 'Viserai,
      // Usurper') are hero cards but entered mid-game by flipping — a card
      // whose every printing is a back face is not pickable. Cards with no
      // printings at all are kept (pre-ingest placeholders).
      whereConditions.push(sql`(NOT EXISTS (
        SELECT 1 FROM ${printings} p WHERE p.card_unique_id = ${cards.cardUniqueId}
      ) OR EXISTS (
        SELECT 1 FROM ${printings} p
         WHERE p.card_unique_id = ${cards.cardUniqueId} AND p.is_front_face = true
      ))`);
      if (opts?.legalIn === 'cc' || opts?.legalIn === 'future_cc') {
        // Superset of CC (whatever the feed flags cc_legal stays), plus ADULT
        // heroes from unreleased sets — a young hero from a future set belongs
        // to a (future) Silver Age, not here.
        whereConditions.push(
          or(
            eq(cards.ccLegal, true),
            and(isFutureReleaseCard(cards.cardUniqueId), sql`NOT ('young' = ANY(${cards.types}))`),
          )!,
        );
      } else if (opts?.legalIn === 'silver_age') {
        // Plus young heroes from unreleased sets (OBK before its release day).
        whereConditions.push(
          or(
            eq(cards.silverAgeLegal, true),
            isFutureSilverAgeCard(cards.cardUniqueId, cards.types),
          )!,
        );
      } else if (opts?.legalIn) {
        whereConditions.push(eq(FORMAT_TO_COLUMN[opts.legalIn], true));
      }

      const heroRows = await db
        .select({
          cardUniqueId: cards.cardUniqueId,
          displayName: cards.displayName,
          name: cards.name,
          types: cards.types,
          classes: cards.classes,
          ccLegal: cards.ccLegal,
          futureRelease: isFutureReleaseCard(cards.cardUniqueId),
          futureSilverAge: isFutureSilverAgeCard(cards.cardUniqueId, cards.types),
          blitzLegal: cards.blitzLegal,
          silverAgeLegal: cards.silverAgeLegal,
          commonerLegal: cards.commonerLegal,
          llLegal: cards.llLegal,
        })
        .from(cards)
        .where(and(...whereConditions))
        .orderBy(
          // Adults first, then young (false sorts before true)
          sql`('young' = ANY(${cards.types}))`,
          // Then by class (first entry in the classes array)
          sql`${cards.classes}[1]`,
          asc(cards.displayName),
        );

      const heroIds = heroRows.map(r => r.cardUniqueId);
      const imageByCardId = new Map<string, string>();
      if (heroIds.length > 0) {
        const printingRows = await db
          .select({ cardUniqueId: printings.cardUniqueId, imageUrl: printings.imageUrl })
          .from(printings)
          .where(
            and(
              inArray(printings.cardUniqueId, heroIds),
              sql`${printings.imageUrl} IS NOT NULL AND ${printings.imageUrl} <> ''`,
            ),
          );
        for (const p of printingRows) {
          if (!imageByCardId.has(p.cardUniqueId) && p.imageUrl) {
            imageByCardId.set(p.cardUniqueId, p.imageUrl);
          }
        }
      }

      return {
        success: true,
        data: heroRows.map(r => ({
          cardUniqueId: r.cardUniqueId,
          name: r.name,
          displayName: r.displayName || r.name,
          imageUrl: imageByCardId.get(r.cardUniqueId) ?? null,
          types: r.types ?? [],
          klass: (r.classes && r.classes[0]) || null,
          ccLegal: r.ccLegal,
          futureCcLegal: r.ccLegal || r.futureRelease === true,
          futureSilverAgeLegal: r.silverAgeLegal || r.futureSilverAge === true,
          blitzLegal: r.blitzLegal,
          silverAgeLegal: r.silverAgeLegal,
          commonerLegal: r.commonerLegal,
          llLegal: r.llLegal,
        })),
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to list hero cards' };
    }
  }

  async setHeroLegality(
    cardUniqueId: string,
    flag: HeroLegalityFlag,
    value: boolean,
  ): AsyncResult<void> {
    if (!HERO_LEGALITY_FLAGS.includes(flag)) {
      return { success: false, error: `Unknown legality flag: ${flag}` };
    }

    const column: Record<HeroLegalityFlag, keyof typeof cards.$inferSelect> = {
      cc_legal: 'ccLegal',
      blitz_legal: 'blitzLegal',
      silver_age_legal: 'silverAgeLegal',
      commoner_legal: 'commonerLegal',
      ll_legal: 'llLegal',
    };

    try {
      const row = await db
        .select({ types: cards.types })
        .from(cards)
        .where(eq(cards.cardUniqueId, cardUniqueId))
        .limit(1);
      if (row.length === 0) {
        return { success: false, error: `Card not found: ${cardUniqueId}` };
      }
      if (!(row[0].types ?? []).includes('hero')) {
        return { success: false, error: `Card is not a hero: ${cardUniqueId}` };
      }

      await db
        .update(cards)
        .set({ [column[flag]]: value } as any)
        .where(eq(cards.cardUniqueId, cardUniqueId));

      return { success: true, data: undefined };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update hero legality' };
    }
  }

  async setHeroYoung(cardUniqueId: string, value: boolean): AsyncResult<void> {
    try {
      const row = await db
        .select({ types: cards.types })
        .from(cards)
        .where(eq(cards.cardUniqueId, cardUniqueId))
        .limit(1);
      if (row.length === 0) {
        return { success: false, error: `Card not found: ${cardUniqueId}` };
      }
      if (!(row[0].types ?? []).includes('hero')) {
        return { success: false, error: `Card is not a hero: ${cardUniqueId}` };
      }

      // Always strip first, then append if true — guarantees idempotency.
      const expr = value
        ? sql`array_append(array_remove(${cards.types}, 'young'), 'young')`
        : sql`array_remove(${cards.types}, 'young')`;

      await db
        .update(cards)
        .set({ types: expr as any })
        .where(eq(cards.cardUniqueId, cardUniqueId));

      return { success: true, data: undefined };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update hero young flag' };
    }
  }
}
