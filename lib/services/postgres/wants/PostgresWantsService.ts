/**
 * PostgreSQL implementation of Wants Service
 *
 * Implements IWantsService using PostgreSQL + Drizzle ORM
 * Uses JOINs to eliminate denormalization
 *
 * NOTE: This is a partial implementation with core methods.
 * Additional methods can be implemented as needed.
 */

import { eq, and, sql, inArray, desc, asc } from 'drizzle-orm';
import { db } from '@/lib/postgres/db';
import { wantsItems, wantsLists, users, printings, cards, binders, inventoryItems } from '@/lib/postgres/schema';
import { generateUniqueBinderSlug, slugifyBinderName } from '@/lib/utils';
import type {
  IWantsService,
  WantsItemDTO,
  CreateWantsItemDTO,
  UpdateWantsItemDTO,
  AddWantsResultDTO,
  RemoveWantsResultDTO,
  WantsFilters,
  WantsListResultDTO,
  WantsStatsDTO,
  PublicWantsResultDTO,
  BulkAddWantsResultDTO,
  ImportResultDTO,
  ImportCardDTO,
  WhoWantsResultDTO,
  WhoWantsGroupedResultDTO,
  WhoWantsFilters,
  WanterDTO,
  WanterGroupedDTO,
  WantedCardDTO,
  WhoWantsSummaryDTO,
  WantsExportDTO,
  AcquireCardInputDTO,
  AcquireWantsResultDTO,
  WantsListDTO,
  CreateWantsListDTO,
  UpdateWantsListDTO,
  MoveWantsItemsResultDTO,
} from '@/lib/services/contracts/IWantsService';
import type { AsyncResult, PaginationOptions } from '@/lib/services/contracts/common';
import { wantsRollup, priorityRank, priorityRankSql } from './wants-rollup';
import { wantsListOpenToSql, wantsListInCombinedSql } from './wants-list-visibility-sql';
import { computeOfferPrice, normalizeOffer, offerFromColumns, offerToColumns, type WantOffer } from '@/lib/wants/offer-price';
import { canAccessWantsList, normalizeWantsListVisibility, type WantsListPurpose } from '@/lib/wants/list-visibility';
import { v4 as uuidv4 } from 'uuid';

export class PostgresWantsService implements IWantsService {
  /**
   * Condition on `wants_items`: the row sits on a list that `viewerId` may use
   * for `purpose`. Undefined for the owner (every list counts).
   */
  private listsOpenTo(
    ownerId: string,
    viewerId: string | undefined,
    purpose: WantsListPurpose = 'view',
    /** True for a read ACROSS the owner's lists (counts, totals): a buy list is never part of that for others. */
    combined = false
  ) {
    if (viewerId && viewerId === ownerId) return undefined;
    return inArray(
      wantsItems.wantsListId,
      db
        .select({ id: wantsLists.id })
        .from(wantsLists)
        .where(combined ? wantsListInCombinedSql(purpose) : wantsListOpenToSql(purpose))
    );
  }

  /**
   * The stored columns for an offer sent with a request. Offers belong to buy
   * lists only; anything else is refused.
   */
  private offerColumns(
    offer: unknown,
    listKind: string
  ): { ok: true; columns: { maxPrice: number | null; pricePercent: number | null } } | { ok: false; error: string } {
    const normalized = normalizeOffer(offer);
    if (!normalized.ok) return normalized;
    if (normalized.offer && listKind !== 'buylist') {
      return { ok: false, error: 'A price can only be set on a card that is on a buy list' };
    }
    return { ok: true, columns: offerToColumns(normalized.offer) };
  }

  /**
   * The wants row an item operation targets.
   *
   * - a list is named: that list's copy of the printing
   * - no list: the card's only copy; when it is on several lists, Main's
   *   copy, else the highest-priority then oldest one
   */
  private async resolveWantRowId(
    userId: string,
    printingId: string,
    wantsListId?: string
  ): Promise<string | null> {
    const conditions = [eq(wantsItems.userId, userId), eq(wantsItems.printingId, printingId)];
    if (wantsListId) conditions.push(eq(wantsItems.wantsListId, wantsListId));

    const [row] = await db
      .select({ id: wantsItems.id })
      .from(wantsItems)
      .innerJoin(wantsLists, eq(wantsLists.id, wantsItems.wantsListId))
      .where(and(...conditions))
      .orderBy(
        desc(wantsLists.isDefault),
        priorityRankSql(wantsItems.priority),
        wantsItems.addedAt,
        wantsItems.id
      )
      .limit(1);
    return row?.id ?? null;
  }

  private async getWantsItemByRowId(rowId: string): Promise<WantsItemDTO | null> {
    const results = await db
      .select(this.buildSelectFields())
      .from(wantsItems)
      .innerJoin(printings, eq(wantsItems.printingId, printings.printingId))
      .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
      .innerJoin(users, eq(wantsItems.userId, users.id))
      .where(eq(wantsItems.id, rowId))
      .limit(1);
    return results.length > 0 ? this.mapToWantsItemDTO(results[0]) : null;
  }

  /**
   * Get a single wants item by printing ID (see resolveWantRowId for which
   * list's copy is returned when no list is named)
   */
  async getWantsItem(userId: string, printingId: string, wantsListId?: string): AsyncResult<WantsItemDTO | null> {
    try {
      const rowId = await this.resolveWantRowId(userId, printingId, wantsListId);
      if (!rowId) return { success: true, data: null };
      return { success: true, data: await this.getWantsItemByRowId(rowId) };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get wants item',
      };
    }
  }

  /**
   * Add a card to a wants list — the named one, or Main when none is named
   * (even if the card already sits on another list).
   */
  async addWantsItem(userId: string, data: CreateWantsItemDTO): AsyncResult<AddWantsResultDTO> {
    try {
      const list = data.wantsListId
        ? await this.findOwnedList(data.wantsListId, userId)
        : await this.ensureDefaultList(userId);
      if (!list) return { success: false, error: 'Wants list not found or access denied' };

      // An offer (buy lists only) — applied to a new card, or replacing an existing card's
      let offerColumns: { maxPrice: number | null; pricePercent: number | null } | undefined;
      if (data.offer !== undefined) {
        const offer = this.offerColumns(data.offer, list.kind);
        if (!offer.ok) return { success: false, error: offer.error };
        offerColumns = offer.columns;
      }
      // A default price: only for a card new to a buy list
      let newCardOfferColumns = offerColumns;
      if (!newCardOfferColumns && data.offerIfNew && list.kind === 'buylist') {
        const offer = this.offerColumns(data.offerIfNew, list.kind);
        if (!offer.ok) return { success: false, error: offer.error };
        newCardOfferColumns = offer.columns;
      }

      const existingId = await this.resolveWantRowId(userId, data.printingId, list.id);

      if (existingId) {
        // Already on this list: add to the quantity (atomic, no read-modify-write).
        const [updated] = await db
          .update(wantsItems)
          .set({
            quantity: sql`${wantsItems.quantity} + ${data.quantity || 1}`,
            ...(offerColumns ?? {}),
            updatedAt: new Date(),
          })
          .where(eq(wantsItems.id, existingId))
          .returning({ quantity: wantsItems.quantity });

        const updatedItem = await this.getWantsItemByRowId(existingId);

        return {
          success: true,
          data: {
            success: true,
            action: 'updated',
            item: updatedItem!,
            message: `Quantity updated to ${updated.quantity}`,
          },
        };
      }

      // Create new item
      const [newItem] = await db
        .insert(wantsItems)
        .values({
          id: uuidv4(),
          userId,
          wantsListId: list.id,
          printingId: data.printingId,
          quantity: data.quantity || 1,
          priority: data.priority || 'medium',
          notes: data.notes || '',
          ...(newCardOfferColumns ?? {}),
          addedAt: new Date(),
          updatedAt: new Date(),
        })
        .returning({ id: wantsItems.id });

      const createdItem = await this.getWantsItemByRowId(newItem.id);

      return {
        success: true,
        data: {
          success: true,
          action: 'created',
          item: createdItem!,
          message: 'Added to wants list',
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to add wants item',
      };
    }
  }

  /**
   * Update an existing wants item (see resolveWantRowId for which list's copy
   * is changed when no list is named)
   */
  async updateWantsItem(
    userId: string,
    printingId: string,
    updates: UpdateWantsItemDTO,
    wantsListId?: string
  ): AsyncResult<WantsItemDTO> {
    try {
      const rowId = await this.resolveWantRowId(userId, printingId, wantsListId);
      if (!rowId) {
        return { success: false, error: 'Item not found after update' };
      }

      // `offer` is not a column: it becomes max_price / price_percent, and is
      // only allowed when the card's list is a buy list.
      const { offer, ...fields } = updates;
      let offerColumns: { maxPrice: number | null; pricePercent: number | null } | undefined;
      if (offer !== undefined) {
        const [row] = await db
          .select({ kind: wantsLists.kind })
          .from(wantsItems)
          .innerJoin(wantsLists, eq(wantsLists.id, wantsItems.wantsListId))
          .where(eq(wantsItems.id, rowId));
        const result = this.offerColumns(offer, row?.kind ?? 'wants');
        if (!result.ok) return { success: false, error: result.error };
        offerColumns = result.columns;
      }

      await db
        .update(wantsItems)
        .set({
          ...fields,
          ...(offerColumns ?? {}),
          updatedAt: new Date(),
        })
        .where(eq(wantsItems.id, rowId));

      const updated = await this.getWantsItemByRowId(rowId);

      if (!updated) {
        return { success: false, error: 'Item not found after update' };
      }

      return { success: true, data: updated };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update wants item',
      };
    }
  }

  /**
   * Remove a card from a wants list (see resolveWantRowId for which list's
   * copy is removed when no list is named)
   */
  async removeWantsItem(
    userId: string,
    printingId: string,
    quantity?: number,
    wantsListId?: string
  ): AsyncResult<RemoveWantsResultDTO> {
    try {
      const rowId = await this.resolveWantRowId(userId, printingId, wantsListId);
      const existing = rowId ? await this.getWantsItemByRowId(rowId) : null;

      if (!rowId || !existing) {
        return { success: false, error: 'Item not found' };
      }

      if (quantity && quantity < existing.quantity) {
        // Reduce quantity
        const newQuantity = existing.quantity - quantity;
        await db
          .update(wantsItems)
          .set({ quantity: newQuantity, updatedAt: new Date() })
          .where(eq(wantsItems.id, rowId));

        return {
          success: true,
          data: {
            success: true,
            action: 'reduced',
            remainingQuantity: newQuantity,
          },
        };
      }

      // Remove completely
      await db.delete(wantsItems).where(eq(wantsItems.id, rowId));

      return {
        success: true,
        data: {
          success: true,
          action: 'removed',
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to remove wants item',
      };
    }
  }

  /**
   * Mark wants cards as acquired into a binder
   *
   * Runs in a single transaction: each card is added to the target binder
   * (merged into an existing NM/EN row for the same printing when present)
   * and its wants item is reduced or removed. Acquire quantities are clamped
   * to the currently wanted quantity.
   */
  async acquireWantsToBinder(
    userId: string,
    targetBinderId: string,
    cardsToAcquire: AcquireCardInputDTO[]
  ): AsyncResult<AcquireWantsResultDTO> {
    try {
      return await db.transaction(async (tx) => {
        // Verify binder ownership
        const targetBinder = await tx.query.binders.findFirst({
          where: and(eq(binders.id, targetBinderId), eq(binders.userId, userId)),
        });

        if (!targetBinder) {
          return {
            success: false,
            error: 'Target binder not found or access denied',
          } as AsyncResult<AcquireWantsResultDTO>;
        }

        const results: AcquireWantsResultDTO['results'] = [];
        let successful = 0;
        let failed = 0;
        let fullyAcquired = 0;
        let partiallyAcquired = 0;
        let mergedInBinder = 0;
        let totalQuantityAcquired = 0;

        for (const acquire of cardsToAcquire) {
          try {
            // Lock the wants row: the named list's copy, else the same
            // choice as resolveWantRowId (only copy, Main's, then by priority).
            const wantConditions = [eq(wantsItems.userId, userId), eq(wantsItems.printingId, acquire.printingId)];
            if (acquire.wantsListId) wantConditions.push(eq(wantsItems.wantsListId, acquire.wantsListId));
            const [locked] = await tx
              .select({ row: wantsItems })
              .from(wantsItems)
              .innerJoin(wantsLists, eq(wantsLists.id, wantsItems.wantsListId))
              .where(and(...wantConditions))
              .orderBy(
                desc(wantsLists.isDefault),
                priorityRankSql(wantsItems.priority),
                wantsItems.addedAt,
                wantsItems.id
              )
              .limit(1)
              .for('update', { of: wantsItems });
            const wantsRow = locked?.row;

            if (!wantsRow) {
              failed++;
              results.push({
                success: false,
                printingId: acquire.printingId,
                name: '',
                action: 'acquired',
                quantity: 0,
                remainingWanted: 0,
                error: 'Card not found in wants list',
              });
              continue;
            }

            const quantityToAcquire = Math.min(acquire.quantity, wantsRow.quantity);
            const remainingWanted = wantsRow.quantity - quantityToAcquire;

            // Card name for the result payload
            const [printingInfo] = await tx
              .select({ displayName: cards.displayName })
              .from(printings)
              .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
              .where(eq(printings.printingId, acquire.printingId))
              .limit(1);

            const cardName = printingInfo?.displayName || 'Unknown';

            // Merge into an existing binder row with default condition/language
            const [existingItem] = await tx
              .select()
              .from(inventoryItems)
              .where(
                and(
                  eq(inventoryItems.binderId, targetBinderId),
                  eq(inventoryItems.printingId, acquire.printingId),
                  eq(inventoryItems.condition, 'NM'),
                  eq(inventoryItems.language, 'EN')
                )
              )
              .for('update');

            if (existingItem) {
              await tx
                .update(inventoryItems)
                .set({ quantity: existingItem.quantity + quantityToAcquire, updatedAt: new Date() })
                .where(eq(inventoryItems.id, existingItem.id));

              mergedInBinder++;
            } else {
              await tx.insert(inventoryItems).values({
                id: uuidv4(),
                userId,
                binderId: targetBinderId,
                printingId: acquire.printingId,
                quantity: quantityToAcquire,
                condition: 'NM',
                language: 'EN',
                forTrade: false,
                forSale: false,
                acquisitionDate: new Date(),
                addedAt: new Date(),
                updatedAt: new Date(),
              });
            }

            // Reduce or remove the wants row
            if (remainingWanted > 0) {
              await tx
                .update(wantsItems)
                .set({ quantity: remainingWanted, updatedAt: new Date() })
                .where(eq(wantsItems.id, wantsRow.id));

              partiallyAcquired++;
            } else {
              await tx.delete(wantsItems).where(eq(wantsItems.id, wantsRow.id));
              fullyAcquired++;
            }

            successful++;
            totalQuantityAcquired += quantityToAcquire;

            results.push({
              success: true,
              printingId: acquire.printingId,
              name: cardName,
              action: remainingWanted > 0 ? 'partial_acquire' : 'acquired',
              quantity: quantityToAcquire,
              remainingWanted,
              mergedInBinder: !!existingItem,
              binderQuantity: existingItem
                ? existingItem.quantity + quantityToAcquire
                : quantityToAcquire,
            });
          } catch (error) {
            failed++;
            results.push({
              success: false,
              printingId: acquire.printingId,
              name: '',
              action: 'acquired',
              quantity: 0,
              remainingWanted: 0,
              error: error instanceof Error ? error.message : 'Acquire failed',
            });
          }
        }

        if (successful > 0) {
          await tx
            .update(binders)
            .set({ statsNeedUpdate: true, lastActivityAt: new Date() })
            .where(eq(binders.id, targetBinderId));
        }

        return {
          success: true,
          data: {
            success: true,
            summary: {
              totalRequested: cardsToAcquire.length,
              successful,
              failed,
              fullyAcquired,
              partiallyAcquired,
              mergedInBinder,
              totalQuantityAcquired,
            },
            results,
            message: `Acquired ${totalQuantityAcquired} cards (${successful} operations successful, ${failed} failed)`,
          },
        } as AsyncResult<AcquireWantsResultDTO>;
      });
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to acquire wants cards',
      };
    }
  }

  /**
   * Get user's wants list with filtering and pagination
   */
  async getUserWants(
    userId: string,
    filters?: WantsFilters,
    options?: PaginationOptions
  ): AsyncResult<WantsListResultDTO> {
    try {
      // One list: that list's rows. No list: the user's wants added up across
      // their lists — a card on several lists is ONE item (summed quantity,
      // highest priority), which is what every caller that does not name a
      // list wants to show.
      //
      // Who is looking decides WHICH lists: the owner sees all of theirs;
      // anyone else only the lists open to their purpose.
      const isOwner = !!filters?.viewerId && filters.viewerId === userId;
      const openTo: WantsListPurpose | undefined = isOwner ? undefined : filters?.purpose ?? 'view';

      const wants = filters?.wantsListId ? wantsItems : wantsRollup({ alias: 'wants_view', openTo });

      const conditions = [eq(wants.userId, userId)];

      if (filters?.wantsListId) {
        conditions.push(eq(wantsItems.wantsListId, filters.wantsListId));
        const open = this.listsOpenTo(userId, filters.viewerId, openTo);
        if (open) conditions.push(open);
      }

      // Apply filters
      if (filters?.search) {
        conditions.push(sql`${cards.displayName} ILIKE ${`%${filters.search}%`}`);
      }

      if (filters?.priority) {
        conditions.push(sql`${wants.priority} = ${filters.priority}`);
      }

      if (filters?.set) {
        conditions.push(eq(printings.set, filters.set.toLowerCase()));
      }

      if (filters?.rarity) {
        conditions.push(eq(printings.rarity, filters.rarity.toLowerCase()));
      }

      if (filters?.foiling) {
        conditions.push(eq(printings.foiling, filters.foiling.toLowerCase()));
      }

      if (filters?.edition) {
        conditions.push(eq(printings.edition, filters.edition.toLowerCase()));
      }

      // Get total count
      const [countResult] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(wants)
        .innerJoin(printings, eq(wants.printingId, printings.printingId))
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .where(and(...conditions));

      const total = countResult?.count || 0;

      // Get paginated results
      const limit = options?.limit || 50;
      const skip = options?.skip || 0;
      const page = Math.floor(skip / limit) + 1;
      const pages = Math.ceil(total / limit);

      const results = await db
        .select(this.buildSelectFields(wants))
        .from(wants)
        .innerJoin(printings, eq(wants.printingId, printings.printingId))
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .innerJoin(users, eq(wants.userId, users.id))
        .where(and(...conditions))
        .orderBy(desc(wants.addedAt))
        .limit(limit)
        .offset(skip);

      const items = results.map((row) => this.mapToWantsItemDTO(row));

      return {
        success: true,
        data: { items, total, page, pages },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get wants list',
      };
    }
  }

  /**
   * Count total wants items for a user
   */
  async countUserWants(userId: string, viewerId?: string): AsyncResult<number> {
    try {
      const [result] = await db
        // A printing on several lists is one want
        .select({ count: sql<number>`count(DISTINCT ${wantsItems.printingId})::int` })
        .from(wantsItems)
        .where(and(eq(wantsItems.userId, userId), this.listsOpenTo(userId, viewerId, 'view', true)));

      return { success: true, data: result?.count || 0 };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to count wants',
      };
    }
  }

  /**
   * Get total quantity of all wants items for a user
   */
  async getTotalWantsQuantity(userId: string, viewerId?: string): AsyncResult<number> {
    try {
      const [result] = await db
        .select({ total: sql<number>`sum(${wantsItems.quantity})::int` })
        .from(wantsItems)
        .where(and(eq(wantsItems.userId, userId), this.listsOpenTo(userId, viewerId, 'view', true)));

      return { success: true, data: result?.total || 0 };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get total quantity',
      };
    }
  }

  /**
   * Get wants list statistics for a user
   */
  async getWantsStats(userId: string): AsyncResult<WantsStatsDTO> {
    try {
      const [stats] = await db
        .select({
          // A printing on several lists is one unique card; copies add up
          totalUniqueCards: sql<number>`count(DISTINCT ${wantsItems.printingId})::int`,
          totalCardQuantity: sql<number>`sum(${wantsItems.quantity})::int`,
          highPriorityUniqueCount: sql<number>`count(DISTINCT ${wantsItems.printingId}) FILTER (WHERE ${wantsItems.priority} = 'high')::int`,
          highPriorityQuantity: sql<number>`sum(${wantsItems.quantity}) FILTER (WHERE ${wantsItems.priority} = 'high')::int`,
          // tcg_low is THE price; tcg_market only when a printing has no low
          totalEstimatedValue: sql<number>`sum(COALESCE(${printings.tcgLow}, ${printings.tcgMarket}) * ${wantsItems.quantity})::real`,
        })
        .from(wantsItems)
        .innerJoin(printings, eq(wantsItems.printingId, printings.printingId))
        .where(eq(wantsItems.userId, userId));

      return {
        success: true,
        data: {
          totalUniqueCards: stats?.totalUniqueCards || 0,
          totalCardQuantity: stats?.totalCardQuantity || 0,
          highPriorityUniqueCount: stats?.highPriorityUniqueCount || 0,
          highPriorityQuantity: stats?.highPriorityQuantity || 0,
          totalEstimatedValue: Math.round((stats?.totalEstimatedValue || 0) * 100) / 100,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get wants stats',
      };
    }
  }

  /**
   * Get another user's public wants list
   */
  async getPublicWants(
    userId: string,
    filters?: WantsFilters,
    options?: PaginationOptions
  ): AsyncResult<PublicWantsResultDTO> {
    try {
      // Get user info
      const userResult = await db.query.users.findFirst({
        where: eq(users.id, userId),
        columns: {
          id: true,
          username: true,
          discordUsername: true,
          countryCode: true,
        },
      });

      if (!userResult) {
        return { success: false, error: 'User not found' };
      }

      // Get wants list
      const wantsResult = await this.getUserWants(userId, filters, options);

      if (!wantsResult.success) {
        return { success: false, error: wantsResult.error };
      }

      return {
        success: true,
        data: {
          items: wantsResult.data.items,
          total: wantsResult.data.total,
          user: {
            _id: userResult.id,
            username: userResult.username,
            discordUsername: userResult.discordUsername || undefined,
            country: userResult.countryCode || undefined,
          },
          isPublic: true,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get public wants',
      };
    }
  }

  /**
   * Add multiple cards to wants list
   */
  async bulkAddWants(userId: string, items: CreateWantsItemDTO[]): AsyncResult<BulkAddWantsResultDTO> {
    try {
      const results: Array<{
        printingId: string;
        success: boolean;
        action?: 'created' | 'updated';
        error?: string;
      }> = [];

      let added = 0;
      let updated = 0;
      let failed = 0;

      for (const item of items) {
        const result = await this.addWantsItem(userId, item);

        if (result.success) {
          if (result.data.action === 'created') added++;
          else if (result.data.action === 'updated') updated++;

          results.push({
            printingId: item.printingId,
            success: true,
            action: result.data.action,
          });
        } else {
          failed++;
          results.push({
            printingId: item.printingId,
            success: false,
            error: result.error,
          });
        }
      }

      return {
        success: true,
        data: {
          summary: {
            total: items.length,
            added,
            updated,
            failed,
          },
          results,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to bulk add wants',
      };
    }
  }

  /**
   * Import cards with name-based lookup
   */
  async bulkImportWants(userId: string, cards: ImportCardDTO[]): AsyncResult<ImportResultDTO> {
    // TODO: Implement name-based card lookup from printings table
    return {
      success: false,
      error: 'bulkImportWants not implemented yet - requires name-based lookup',
    };
  }

  /**
   * Get all users who want a specific printing
   */
  async getWhoWantsPrinting(printingId: string, options?: PaginationOptions): AsyncResult<WhoWantsResultDTO> {
    // TODO: Implement
    return { success: false, error: 'getWhoWantsPrinting not implemented yet' };
  }

  /**
   * Get all users who want any printing of a card
   */
  async getWhoWantsCard(cardUniqueId: string, options?: PaginationOptions): AsyncResult<WhoWantsResultDTO> {
    // TODO: Implement
    return { success: false, error: 'getWhoWantsCard not implemented yet' };
  }

  /**
   * Find all users who want specific printings (batch query)
   */
  async getWhoWantsPrintings(
    printingIds: string[],
    filters?: WhoWantsFilters,
    options?: PaginationOptions
  ): AsyncResult<WhoWantsGroupedResultDTO> {
    return this.whoWants((wants) => inArray(wants.printingId, printingIds), 'specific_printings', filters, options);
  }

  /**
   * Find all users who want any printing of specified cards (batch query)
   */
  async getWhoWantsCards(
    cardUniqueIds: string[],
    filters?: WhoWantsFilters,
    options?: PaginationOptions
  ): AsyncResult<WhoWantsGroupedResultDTO> {
    return this.whoWants(() => inArray(printings.cardUniqueId, cardUniqueIds), 'all_versions', filters, options);
  }

  /**
   * Shared "who wants" lookup: every want matching `match`, grouped per user
   * (only the matching cards are listed), sorted, then paged over USERS.
   * Reads the cross-list rollup, so a printing on several of a user's lists
   * is one card with the summed quantity.
   * Only lists open to who-wants are counted (see wantsRollup's `openTo`).
   */
  private async whoWants(
    match: (wants: ReturnType<typeof wantsRollup>) => ReturnType<typeof inArray>,
    mode: 'specific_printings' | 'all_versions',
    filters: WhoWantsFilters = {},
    options: PaginationOptions = {},
  ): AsyncResult<WhoWantsGroupedResultDTO> {
    try {
      // Other people's wants: only the lists open to who-wants count.
      const wants = wantsRollup({ openTo: 'whoWants' });
      const conditions = [match(wants)];
      if (filters.country) conditions.push(eq(users.countryCode, filters.country.toUpperCase()));
      if (filters.state) conditions.push(eq(users.stateCode, filters.state));

      const rows = await db
        .select({
          userId: users.id,
          username: users.username,
          discordId: users.discordId,
          country: users.countryCode,
          printingId: wants.printingId,
          quantity: wants.quantity,
          priority: wants.priority,
          notes: wants.notes,
          displayName: cards.displayName,
          color: cards.color,
          set: printings.set,
          edition: printings.edition,
          foiling: printings.foiling,
          rarity: printings.rarity,
          imageUrl: printings.imageUrl,
          tcgMarket: printings.tcgMarket,
          tcgLow: printings.tcgLow,
        })
        .from(wants)
        .innerJoin(users, eq(wants.userId, users.id))
        .innerJoin(printings, eq(wants.printingId, printings.printingId))
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .where(and(...conditions));

      const byUser = new Map<string, WanterGroupedDTO>();
      for (const r of rows) {
        let w = byUser.get(r.userId);
        if (!w) {
          w = {
            user_id: r.userId, username: r.username, discord_id: r.discordId ?? null, country: r.country ?? null,
            wanted_cards: [], total_cards_wanted: 0, total_value: 0, unique_printings_wanted: 0, high_priority_count: 0,
          };
          byUser.set(r.userId, w);
        }
        w.wanted_cards.push({
          printing_id: r.printingId, display_name: r.displayName ?? '', quantity: r.quantity,
          priority: r.priority as WantedCardDTO['priority'], notes: r.notes ?? '',
          tcg_market: r.tcgMarket ?? 0, tcg_low: r.tcgLow ?? 0,
          set: r.set ?? '', edition: r.edition ?? '', foiling: r.foiling ?? '', rarity: r.rarity ?? '',
          color: r.color ?? '', image_url: r.imageUrl ?? '', tags: [],
        });
        w.total_cards_wanted += r.quantity;
        w.total_value += (r.tcgLow ?? 0) * r.quantity; // tcg_low is THE price
        w.unique_printings_wanted += 1;
        if (r.priority === 'high') w.high_priority_count += 1;
      }

      const sortBy = filters.sortBy ?? 'username';
      const wanters = [...byUser.values()].sort((a, b) =>
        sortBy === 'quantity' ? b.total_cards_wanted - a.total_cards_wanted
        : sortBy === 'priority' ? b.high_priority_count - a.high_priority_count
        : a.username.localeCompare(b.username));

      const limit = options.limit ?? 50;
      const skip = options.skip ?? 0;
      return {
        success: true,
        data: {
          wanters: wanters.slice(skip, skip + limit),
          summary: {
            total_wanters_found: wanters.length,
            total_cards_wanted: wanters.reduce((n, w) => n + w.total_cards_wanted, 0),
            total_unique_printings: new Set(rows.map(r => r.printingId)).size,
            high_priority_total: wanters.reduce((n, w) => n + w.high_priority_count, 0),
            page: Math.floor(skip / limit) + 1,
            limit,
            total_pages: Math.max(1, Math.ceil(wanters.length / limit)),
            search_mode: mode,
            filters_applied: { country: filters.country ?? null, state: filters.state ?? null },
          },
        },
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to find who wants' };
    }
  }

  /**
   * Get all wants items for a user (for trade analysis)
   */
  async getAllWantsForUser(userId: string, viewerId?: string): AsyncResult<WantsItemDTO[]> {
    try {
      const results = await db
        .select(this.buildSelectFields())
        .from(wantsItems)
        .innerJoin(printings, eq(wantsItems.printingId, printings.printingId))
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .innerJoin(users, eq(wantsItems.userId, users.id))
        .where(and(eq(wantsItems.userId, userId), this.listsOpenTo(userId, viewerId, 'matching')));

      return { success: true, data: results.map((row) => this.mapToWantsItemDTO(row)) };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get wants for user',
      };
    }
  }

  /**
   * Export all wants items for a user
   */
  async exportWants(userId: string): AsyncResult<WantsExportDTO[]> {
    try {
      const results = await db
        .select({
          printingId: wantsItems.printingId,
          quantity: wantsItems.quantity,
          priority: wantsItems.priority,
          notes: wantsItems.notes,
          addedAt: wantsItems.addedAt,
          displayName: cards.displayName,
          set: printings.set,
          foiling: printings.foiling,
          tcgMarket: printings.tcgMarket,
          tcgLow: printings.tcgLow,
          imageUrl: printings.imageUrl,
        })
        .from(wantsItems)
        .innerJoin(printings, eq(wantsItems.printingId, printings.printingId))
        .innerJoin(cards, eq(printings.cardUniqueId, cards.cardUniqueId))
        .where(eq(wantsItems.userId, userId))
        .orderBy(desc(wantsItems.addedAt));

      const exportData: WantsExportDTO[] = results.map((row) => ({
        printingId: row.printingId,
        display_name: row.displayName,
        set: row.set,
        foiling: row.foiling,
        quantity: row.quantity,
        priority: row.priority as 'high' | 'medium' | 'low',
        notes: row.notes || undefined,
        addedAt: row.addedAt,
        tcg_market: row.tcgMarket ?? undefined,
        tcg_low: row.tcgLow ?? undefined,
        image_url: row.imageUrl ?? undefined,
      }));

      return { success: true, data: exportData };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export wants',
      };
    }
  }

  // ============================================================================
  // HELPER METHODS
  // ============================================================================

  /**
   * Build SELECT fields for wants queries
   */
  // ============================================================================
  // WANTS LISTS
  // ============================================================================

  /** The user's Main list, created if it does not exist yet. */
  private async ensureDefaultList(userId: string) {
    const [existing] = await db
      .select()
      .from(wantsLists)
      .where(and(eq(wantsLists.userId, userId), eq(wantsLists.isDefault, true)));
    if (existing) return existing;

    const taken = await db.select({ slug: wantsLists.slug }).from(wantsLists).where(eq(wantsLists.userId, userId));
    const [created] = await db
      .insert(wantsLists)
      .values({
        id: uuidv4(),
        userId,
        name: 'Main',
        slug: generateUniqueBinderSlug('main', taken.map((t) => t.slug)),
        isDefault: true,
      })
      // Another request may have created it in between.
      .onConflictDoNothing()
      .returning();
    if (created) return created;

    const [raced] = await db
      .select()
      .from(wantsLists)
      .where(and(eq(wantsLists.userId, userId), eq(wantsLists.isDefault, true)));
    return raced;
  }

  /** A list the user owns, or null. */
  private async findOwnedList(listId: string, userId: string) {
    const [list] = await db
      .select()
      .from(wantsLists)
      .where(and(eq(wantsLists.id, listId), eq(wantsLists.userId, userId)));
    return list ?? null;
  }

  /**
   * Column changes for a visibility change, validated by the shared rules
   * (a real level, boolean switches only). No cross-field fixing is needed:
   * a private list counts for nobody else whatever its switches say.
   */
  private visibilityColumns(
    change: Record<string, unknown> | undefined
  ): { ok: true; columns: Partial<typeof wantsLists.$inferInsert> } | { ok: false; error: string } {
    if (!change) return { ok: true, columns: {} };
    const normalized = normalizeWantsListVisibility(change);
    if (!normalized.ok) return normalized;

    const { level, allowInMatching, allowWhoWants, allowDiscordCommands } = normalized.value;
    const columns: Partial<typeof wantsLists.$inferInsert> = {};
    if (level !== undefined) columns.visibilityLevel = level;
    if (allowInMatching !== undefined) columns.allowInMatching = allowInMatching;
    if (allowWhoWants !== undefined) columns.allowWhoWants = allowWhoWants;
    if (allowDiscordCommands !== undefined) columns.allowDiscordCommands = allowDiscordCommands;
    return { ok: true, columns };
  }

  private mapToWantsListDTO(
    list: typeof wantsLists.$inferSelect,
    counts: { itemCount: number; totalQuantity: number } = { itemCount: 0, totalQuantity: 0 }
  ): WantsListDTO {
    return {
      id: list.id,
      userId: list.userId,
      name: list.name,
      slug: list.slug,
      description: list.description || undefined,
      isDefault: list.isDefault,
      kind: list.kind === 'buylist' ? 'buylist' : 'wants',
      visibility: {
        level: (list.visibilityLevel === 'friends' ? 'private' : list.visibilityLevel) as WantsListDTO['visibility']['level'],
        allowInMatching: list.allowInMatching,
        allowWhoWants: list.allowWhoWants,
        allowDiscordCommands: list.allowDiscordCommands,
      },
      hideValue: list.hideValue,
      pinnedInNav: list.pinnedInNav,
      archived: list.archived,
      itemCount: counts.itemCount,
      totalQuantity: counts.totalQuantity,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
    };
  }

  async listWantsLists(userId: string, options?: { includeArchived?: boolean }): AsyncResult<WantsListDTO[]> {
    try {
      await this.ensureDefaultList(userId);

      const conditions = [eq(wantsLists.userId, userId)];
      if (!options?.includeArchived) conditions.push(eq(wantsLists.archived, false));

      const rows = await db
        .select({
          list: wantsLists,
          itemCount: sql<number>`count(${wantsItems.id})::int`,
          totalQuantity: sql<number>`coalesce(sum(${wantsItems.quantity}), 0)::int`,
        })
        .from(wantsLists)
        .leftJoin(wantsItems, eq(wantsItems.wantsListId, wantsLists.id))
        .where(and(...conditions))
        .groupBy(wantsLists.id)
        .orderBy(desc(wantsLists.isDefault), sql`lower(${wantsLists.name})`, wantsLists.id);

      return {
        success: true,
        data: rows.map((r) => this.mapToWantsListDTO(r.list, { itemCount: r.itemCount, totalQuantity: r.totalQuantity })),
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to list wants lists' };
    }
  }

  async getWantsList(listId: string, viewerId?: string): AsyncResult<WantsListDTO | null> {
    try {
      const [row] = await db
        .select({
          list: wantsLists,
          itemCount: sql<number>`count(${wantsItems.id})::int`,
          totalQuantity: sql<number>`coalesce(sum(${wantsItems.quantity}), 0)::int`,
        })
        .from(wantsLists)
        .leftJoin(wantsItems, eq(wantsItems.wantsListId, wantsLists.id))
        .where(eq(wantsLists.id, listId))
        .groupBy(wantsLists.id);

      if (!row) return { success: true, data: null };

      const dto = this.mapToWantsListDTO(row.list, { itemCount: row.itemCount, totalQuantity: row.totalQuantity });
      if (!canAccessWantsList(dto, 'view', viewerId)) {
        return { success: false, error: 'Access denied: This wants list is private' };
      }
      return { success: true, data: dto };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to get wants list' };
    }
  }

  async createWantsList(userId: string, data: CreateWantsListDTO): AsyncResult<WantsListDTO> {
    try {
      const name = (data.name ?? '').trim();
      if (!name) return { success: false, error: 'A wants list needs a name' };

      const visibility = this.visibilityColumns(data.visibility);
      if (!visibility.ok) return { success: false, error: visibility.error };

      const kind = data.kind ?? 'wants';
      if (kind !== 'wants' && kind !== 'buylist') {
        return { success: false, error: 'A list is either a wants list or a buy list' };
      }

      await this.ensureDefaultList(userId);

      const taken = await db.select({ slug: wantsLists.slug }).from(wantsLists).where(eq(wantsLists.userId, userId));
      // Same slug rules as binders (bounded uniquifier). A name with nothing
      // sluggable in it falls back to "list".
      const slug = generateUniqueBinderSlug(slugifyBinderName(name) ? name : 'list', taken.map((t) => t.slug));

      const [created] = await db
        .insert(wantsLists)
        .values({
          id: uuidv4(),
          userId,
          name,
          slug,
          kind,
          description: data.description?.trim() || null,
          ...visibility.columns,
          ...(data.hideValue !== undefined ? { hideValue: data.hideValue } : {}),
        })
        .returning();

      return { success: true, data: this.mapToWantsListDTO(created) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to create wants list' };
    }
  }

  async updateWantsList(listId: string, userId: string, updates: UpdateWantsListDTO): AsyncResult<WantsListDTO> {
    try {
      const list = await this.findOwnedList(listId, userId);
      if (!list) return { success: false, error: 'Wants list not found or access denied' };

      const changes: Partial<typeof wantsLists.$inferInsert> = { updatedAt: new Date() };
      if (updates.name !== undefined) {
        const name = updates.name.trim();
        if (!name) return { success: false, error: 'A wants list needs a name' };
        // The slug is left alone on purpose: shared links keep working.
        changes.name = name;
      }
      if (updates.description !== undefined) changes.description = updates.description.trim() || null;
      if (updates.pinnedInNav !== undefined) changes.pinnedInNav = updates.pinnedInNav;
      if (updates.archived !== undefined) {
        if (updates.archived && list.isDefault) {
          return { success: false, error: 'The Main wants list cannot be archived' };
        }
        changes.archived = updates.archived;
      }
      const visibility = this.visibilityColumns(updates.visibility);
      if (!visibility.ok) return { success: false, error: visibility.error };
      Object.assign(changes, visibility.columns);
      if (updates.hideValue !== undefined) changes.hideValue = updates.hideValue;

      const [updated] = await db.update(wantsLists).set(changes).where(eq(wantsLists.id, listId)).returning();
      return { success: true, data: this.mapToWantsListDTO(updated) };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to update wants list' };
    }
  }

  async deleteWantsList(listId: string, userId: string): AsyncResult<boolean> {
    try {
      const list = await this.findOwnedList(listId, userId);
      if (!list) return { success: false, error: 'Wants list not found or access denied' };
      if (list.isDefault) return { success: false, error: 'The Main wants list cannot be deleted' };

      // Its cards go with it (foreign key cascade).
      await db.delete(wantsLists).where(eq(wantsLists.id, listId));
      return { success: true, data: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to delete wants list' };
    }
  }

  async moveWantsItems(
    userId: string,
    fromListId: string,
    toListId: string,
    printingIds: string[]
  ): AsyncResult<MoveWantsItemsResultDTO> {
    try {
      if (fromListId === toListId) return { success: false, error: 'Choose a different list to move to' };
      const [from, to] = await Promise.all([
        this.findOwnedList(fromListId, userId),
        this.findOwnedList(toListId, userId),
      ]);
      if (!from || !to) return { success: false, error: 'Wants list not found or access denied' };
      if (printingIds.length === 0) return { success: true, data: { moved: 0 } };

      const moved = await db.transaction(async (tx) => {
        const sources = await tx
          .select()
          .from(wantsItems)
          .where(and(eq(wantsItems.wantsListId, fromListId), inArray(wantsItems.printingId, printingIds)))
          .for('update');
        if (sources.length === 0) return 0;

        const targets = await tx
          .select()
          .from(wantsItems)
          .where(and(
            eq(wantsItems.wantsListId, toListId),
            inArray(wantsItems.printingId, sources.map((s) => s.printingId))
          ))
          .for('update');
        const targetByPrinting = new Map(targets.map((t) => [t.printingId, t]));

        for (const source of sources) {
          const target = targetByPrinting.get(source.printingId);
          if (target) {
            // Already on the target list: add the copies, keep the higher priority.
            await tx
              .update(wantsItems)
              .set({
                quantity: target.quantity + source.quantity,
                priority: priorityRank(source.priority) < priorityRank(target.priority) ? source.priority : target.priority,
                notes: target.notes || source.notes,
                updatedAt: new Date(),
              })
              .where(eq(wantsItems.id, target.id));
            await tx.delete(wantsItems).where(eq(wantsItems.id, source.id));
          } else {
            await tx
              .update(wantsItems)
              .set({
                wantsListId: toListId,
                // An offer only means something on a buy list
                ...(to.kind === 'buylist' ? {} : { maxPrice: null, pricePercent: null }),
                updatedAt: new Date(),
              })
              .where(eq(wantsItems.id, source.id));
          }
        }
        return sources.length;
      });

      return { success: true, data: { moved } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to move wants items' };
    }
  }

  /** `offer` and today's `offerPrice` (a percent offer worked out from tcg_low) for a row. */
  private offerFields(row: { maxPrice?: number | null; pricePercent?: number | null; tcgLow?: number | null }): {
    offer: WantOffer | null;
    offerPrice: number | null;
  } {
    const offer = offerFromColumns(row);
    return { offer, offerPrice: computeOfferPrice(offer, row.tcgLow) };
  }

  /**
   * `wants` is where the wants columns come from: the table (one row per list
   * copy) or the cross-list rollup (one row per printing).
   */
  private buildSelectFields(wants: typeof wantsItems | ReturnType<typeof wantsRollup> = wantsItems) {
    return {
      // Wants item fields
      id: wants.id,
      userId: wants.userId,
      wantsListId: wants.wantsListId,
      printingId: wants.printingId,
      quantity: wants.quantity,
      priority: wants.priority,
      notes: wants.notes,
      addedAt: wants.addedAt,
      updatedAt: wants.updatedAt,
      // The offer lives on a list's own row; the cross-list rollup has none
      ...(wants === wantsItems ? { maxPrice: wantsItems.maxPrice, pricePercent: wantsItems.pricePercent } : {}),
      // Printing fields via JOIN
      set: printings.set,
      edition: printings.edition,
      foiling: printings.foiling,
      rarity: printings.rarity,
      collectorNumber: printings.collectorNumber,
      isExtendedArt: printings.isExtendedArt,
      imageUrl: printings.imageUrl,
      tcgplayerUrl: printings.tcgplayerUrl,
      tcgLow: printings.tcgLow,
      tcgMid: printings.tcgMid,
      tcgHigh: printings.tcgHigh,
      tcgMarket: printings.tcgMarket,
      hasPrice: printings.hasPrice,
      priceUpdatedAt: printings.priceUpdatedAt,
      printingCreatedAt: printings.createdAt,
      printingUpdatedAt: printings.updatedAt,
      // Card fields via JOIN
      cardUniqueId: cards.cardUniqueId,
      name: cards.name,
      displayName: cards.displayName,
      pitch: cards.pitch,
      color: cards.color,
      typeText: cards.typeText,
      typeTextDisplay: cards.typeTextDisplay,
      text: cards.text,
      // User fields via JOIN
      discordUsername: users.discordUsername,
      discordId: users.discordId,
      userCountry: users.countryCode,
    };
  }

  /**
   * Map database row to WantsItemDTO
   */
  private mapToWantsItemDTO(row: any): WantsItemDTO {
    return {
      _id: row.id,
      userId: row.userId,
      wantsListId: row.wantsListId ?? undefined,
      ...this.offerFields(row),
      printingId: row.printingId,
      card_unique_id: row.cardUniqueId,
      quantity: row.quantity,
      priority: row.priority,
      notes: row.notes || undefined,
      // Denormalized user fields
      discordUsername: row.discordUsername || undefined,
      discordId: row.discordId || undefined,
      userCountry: row.userCountry || undefined,
      // Denormalized printing fields
      display_name: row.displayName,
      name: row.name,
      pitch: row.pitch ?? undefined,
      set: row.set,
      edition: row.edition,
      foiling: row.foiling,
      rarity: row.rarity,
      collector_number: row.collectorNumber || undefined,
      color: row.color || undefined,
      type_text: row.typeText || undefined,
      type_text_display: row.typeTextDisplay || undefined,
      card_text: row.text || undefined,
      is_extended_art: row.isExtendedArt || false,
      image_url: row.imageUrl || undefined,
      tcgplayer_url: row.tcgplayerUrl || undefined,
      // Pricing fields
      tcg_low: row.tcgLow ?? undefined,
      tcg_mid: row.tcgMid ?? undefined,
      tcg_high: row.tcgHigh ?? undefined,
      tcg_market: row.tcgMarket ?? undefined,
      has_price: row.hasPrice || false,
      price_updated_at: row.priceUpdatedAt || undefined,
      // Timestamps
      printingCreatedAt: row.printingCreatedAt || undefined,
      printingUpdatedAt: row.printingUpdatedAt || undefined,
      addedAt: row.addedAt,
      createdAt: row.addedAt,
      updatedAt: row.updatedAt || undefined,
    };
  }
}
