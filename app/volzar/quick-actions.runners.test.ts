// Runner-level tests for the quick actions (client services mocked).
// The formatter tests live in quick-actions.test.ts; these cover the thin
// wiring — specifically that fetches can never truncate before the
// client-side featured/system partition hides personal decks.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/client', () => ({
  bindersClient: { getUserBinders: vi.fn(), getBinderCards: vi.fn(), addCardsToBinder: vi.fn(), updateBinderCard: vi.fn(), deleteBinderCard: vi.fn(), createBinder: vi.fn(), swapBinderCardPrinting: vi.fn() },
  wantsClient: { getUserWants: vi.fn(), addWantsItem: vi.fn(), removeWantsItem: vi.fn() },
  decksClient: { getUserDecks: vi.fn(), getDeck: vi.fn(), getInventoryComparison: vi.fn(), addPrintings: vi.fn(), removePrinting: vi.fn(), swapPrinting: vi.fn() },
}));

// Which wants list an add lands on: Main (no list id) unless a test says otherwise
vi.mock('@/lib/wants/add-target-client', () => ({
  currentWantsAddTarget: vi.fn(async () => ({ listId: undefined, name: 'Main', hasChoice: false })),
}));

// Import AFTER mocks (vi.mock is hoisted)
import { currentWantsAddTarget } from '@/lib/wants/add-target-client';
import {
  QUICK_ACTIONS, runHeroKit, fetchToBeatHeroes,
  addSearchSelectionToBinder, addSearchSelectionToWants, addSearchSelectionToDeck,
  adjustRowQuantity, createBinderTarget, swapRowPrinting, undoRowRemoval,
  moveDeckRow, removeAllDeckCopies, fetchDeckOwnership, fetchLatestGameForDeck,
  fetchRailDecks,
} from './quick-actions';
import { bindersClient, decksClient, wantsClient } from '@/lib/client';

const mockGetUserDecks = vi.mocked(decksClient.getUserDecks);
const mockAddCardsToBinder = vi.mocked(bindersClient.addCardsToBinder);
const mockUpdateBinderCard = vi.mocked(bindersClient.updateBinderCard);
const mockDeleteBinderCard = vi.mocked(bindersClient.deleteBinderCard);
const mockCreateBinder = vi.mocked(bindersClient.createBinder);
const mockSwapBinderCardPrinting = vi.mocked(bindersClient.swapBinderCardPrinting);
const mockSwapDeckPrinting = vi.mocked(decksClient.swapPrinting);
const mockAddWantsItem = vi.mocked(wantsClient.addWantsItem);
const mockRemoveWantsItem = vi.mocked(wantsClient.removeWantsItem);
const mockAddPrintings = vi.mocked(decksClient.addPrintings);
const mockRemovePrinting = vi.mocked(decksClient.removePrinting);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('runHeroKit', () => {
  it('requests the PUBLIC view — the authenticated superadmin/curator branches return lists without cards', async () => {
    // GET /api/curated-lists routes superadmins to getAllLists() and curators
    // to getListsForCurator(), both card-less admin listings — so the kit card
    // rendered empty for exactly those roles. view=public forces the
    // published-lists-with-cards branch for every caller.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: [] }),
    } as any);

    await runHeroKit('dorinthea ironsong', 'Dorinthea Ironsong', 'Classic Constructed');

    const url = String(fetchSpy.mock.calls[0][0]);
    expect(url).toContain('view=public');
    expect(url).toContain('heroName=dorinthea%20ironsong');
    fetchSpy.mockRestore();
  });
});

describe('fetchToBeatHeroes', () => {
  it('paginates past the route cap (50/page) so every featured hero reaches the dropdown', async () => {
    // /api/decks/community clamps limit to 50; with 116+ featured decks a
    // single request derives the hero list from under half the decks — heroes
    // whose decks sort later never appear in the picker.
    const deck = (heroName: string) => ({ heroName, heroDisplayName: heroName, format: 'Classic Constructed' });
    const pages: Record<string, any> = {
      '1': { decks: Array.from({ length: 50 }, (_, i) => deck(`hero_page1_${i}`)), total: 60 },
      '2': { decks: Array.from({ length: 10 }, (_, i) => deck(`hero_page2_${i}`)), total: 60 },
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => ({
      ok: true,
      json: async () => ({ success: true, data: pages[new URL(String(url), 'http://x').searchParams.get('page') ?? '1'] }),
    }) as any);

    const heroes = await fetchToBeatHeroes();

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(heroes).toHaveLength(60);
    expect(heroes.some((h) => h.heroName === 'hero_page2_3')).toBe(true);
    fetchSpy.mockRestore();
  });

  it('canonicalizes display names — stored lowercase hero names render proper-cased like the kit picker', async () => {
    // Decks store hero_name in card-name (lowercase) form; the API's
    // heroDisplayName is unreliable (often the same lowercase string), which
    // showed as mixed casing in the picker. Resolve through the hero
    // constants (nickname map) exactly like fetchKitHeroes does.
    const decks = [
      { heroName: 'arakni, huntsman', format: 'Classic Constructed' },
      { heroName: 'cindra, dracai of retribution', heroDisplayName: 'cindra, dracai of retribution', format: 'Classic Constructed' },
      { heroName: 'dash i/o', format: 'Classic Constructed' },
    ];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { decks, total: decks.length } }),
    } as any);

    const names = (await fetchToBeatHeroes()).map((h) => h.displayName);

    expect(names).toContain('Arakni, Huntsman');
    expect(names).toContain('Cindra, Dracai of Retribution');
    expect(names).toContain('Dash I/O');
    fetchSpy.mockRestore();
  });
});

// Payload shape produced by CardSearchDialog's onSelectCard.
const selection = (over: Record<string, unknown> = {}) => ({
  card: { unique_id: 'cu1', name: 'Enlightened Strike' },
  printing: { printing_id: 'pr1', display_name: 'Enlightened Strike (Red)' },
  quantity: 2,
  forTrade: true,
  ...over,
});

describe('addSearchSelectionToBinder', () => {
  it('passes printingId, quantity, and forTrade through to addCardsToBinder for the chosen binder', async () => {
    mockAddCardsToBinder.mockResolvedValue({ success: true, data: {} } as any);

    const result = await addSearchSelectionToBinder('binder-9', selection() as any);

    expect(mockAddCardsToBinder).toHaveBeenCalledWith('binder-9', [
      { printingId: 'pr1', quantity: 2, forTrade: true },
    ]);
    expect(result).toEqual({ ok: true, name: 'Enlightened Strike (Red)' });
  });

  it('preserves forTrade=false — server/service defaults elsewhere coerce ?? true', async () => {
    mockAddCardsToBinder.mockResolvedValue({ success: true, data: {} } as any);

    await addSearchSelectionToBinder('binder-9', selection({ forTrade: false }) as any);

    expect(mockAddCardsToBinder.mock.calls[0][1][0].forTrade).toBe(false);
  });

  it('returns an error without calling the client when the selection has no printing id', async () => {
    const result = await addSearchSelectionToBinder('binder-9', selection({ printing: {} }) as any);

    expect(mockAddCardsToBinder).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  it('surfaces the client error on failure', async () => {
    mockAddCardsToBinder.mockResolvedValue({ success: false, error: 'nope' } as any);

    const result = await addSearchSelectionToBinder('binder-9', selection() as any);

    expect(result).toEqual({ ok: false, error: 'nope' });
  });
});

describe('addSearchSelectionToWants', () => {
  it('adds the selected printing and quantity to the wants list', async () => {
    mockAddWantsItem.mockResolvedValue({ success: true, data: {} } as any);

    const result = await addSearchSelectionToWants(selection() as any);

    // no list named: the user's Main list, as before
    expect(mockAddWantsItem).toHaveBeenCalledWith('pr1', 2, 'medium', undefined);
    expect(result).toEqual({ ok: true, name: 'Enlightened Strike (Red)' });
  });

  it('adds to the wants list the user is adding to, and says which', async () => {
    mockAddWantsItem.mockResolvedValue({ success: true, data: {} } as any);
    vi.mocked(currentWantsAddTarget).mockResolvedValueOnce({ listId: 'list-kano', name: 'Kano Deck', hasChoice: true });

    const result = await addSearchSelectionToWants(selection() as any);

    expect(mockAddWantsItem).toHaveBeenCalledWith('pr1', 2, 'medium', 'list-kano');
    expect(result).toEqual({ ok: true, name: 'Enlightened Strike (Red)', note: 'Added to Kano Deck' });
  });

  it('falls back to printing.unique_id — the dialog maps printing_id onto unique_id in its grouped shape', async () => {
    mockAddWantsItem.mockResolvedValue({ success: true, data: {} } as any);

    await addSearchSelectionToWants(selection({ printing: { unique_id: 'pr2', display_name: 'X' } }) as any);

    expect(mockAddWantsItem).toHaveBeenCalledWith('pr2', 2, 'medium', undefined);
  });

  it('surfaces the client error on failure', async () => {
    mockAddWantsItem.mockResolvedValue({ success: false, error: 'wants down' } as any);

    const result = await addSearchSelectionToWants(selection() as any);

    expect(result).toEqual({ ok: false, error: 'wants down' });
  });
});

describe('addSearchSelectionToDeck', () => {
  it('adds a non-equipment card to the maindeck of the deck (by public id)', async () => {
    mockAddPrintings.mockResolvedValue({ success: true, data: {} } as any);

    const result = await addSearchSelectionToDeck('pub-1', selection() as any);

    expect(mockAddPrintings).toHaveBeenCalledWith('pub-1', [
      { printingId: 'pr1', quantity: 2, category: 'maindeck' },
    ]);
    expect(result).toEqual({ ok: true, name: 'Enlightened Strike (Red)' });
  });

  it('routes equipment/weapon-typed cards to the equipment category (same rule as the deck editor)', async () => {
    mockAddPrintings.mockResolvedValue({ success: true, data: {} } as any);

    await addSearchSelectionToDeck('pub-1', selection({
      card: { unique_id: 'cu2', name: 'Fyendal\'s Spring Tunic', types: ['Generic', 'Equipment'] },
    }) as any);

    expect(mockAddPrintings.mock.calls[0][1][0].category).toBe('equipment');
  });

  it('routes hero-typed cards to the hero category', async () => {
    mockAddPrintings.mockResolvedValue({ success: true, data: {} } as any);

    await addSearchSelectionToDeck('pub-1', selection({
      card: { unique_id: 'cu3', name: 'Dorinthea', types: ['Hero', 'Young'] },
    }) as any);

    expect(mockAddPrintings.mock.calls[0][1][0].category).toBe('hero');
  });

  it('falls back to printing types when the grouped card has none', async () => {
    mockAddPrintings.mockResolvedValue({ success: true, data: {} } as any);

    await addSearchSelectionToDeck('pub-1', selection({
      card: { unique_id: 'cu4', name: 'Sword' },
      printing: { printing_id: 'pr4', display_name: 'Sword', types: ['Warrior', 'Weapon'] },
    }) as any);

    expect(mockAddPrintings.mock.calls[0][1][0].category).toBe('equipment');
  });

  it('returns an error without calling the client when the selection has no printing id', async () => {
    const result = await addSearchSelectionToDeck('pub-1', selection({ printing: {} }) as any);

    expect(mockAddPrintings).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  it('surfaces the client error on failure', async () => {
    mockAddPrintings.mockResolvedValue({ success: false, error: 'deck locked' } as any);

    const result = await addSearchSelectionToDeck('pub-1', selection() as any);

    expect(result).toEqual({ ok: false, error: 'deck locked' });
  });
});

describe('decks quick action', () => {
  it('requests ALL decks — a page-size cap would fill with featured/system decks and hide personal ones', async () => {
    // A curator's /api/decks response interleaves featured + system decks with
    // personal ones; summarizeDecks partitions client-side, so any server-side
    // limit silently truncates the personal list (same bug as the /decks page,
    // fixed in 1fccbc6 by requesting a non-paginating limit).
    mockGetUserDecks.mockResolvedValue({ success: true, data: { decks: [] } } as any);

    const action = QUICK_ACTIONS.find((a) => a.id === 'decks')!;
    await action.run();

    expect(mockGetUserDecks).toHaveBeenCalledTimes(1);
    const pagination = mockGetUserDecks.mock.calls[0][1] as { limit?: number } | undefined;
    expect(pagination?.limit ?? 0).toBeGreaterThanOrEqual(100000);
  });
});

describe('adjustRowQuantity', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    qty: 3, name: 'Pummel', itemId: 'item-1',
    preview: { imageUrl: '', name: 'Pummel', printingId: 'pr1' },
    ...over,
  }) as any;

  it('binder +1 patches the inventory item to the new quantity', async () => {
    mockUpdateBinderCard.mockResolvedValue({ success: true, data: {} } as any);

    const result = await adjustRowQuantity({ kind: 'binder', binderId: 'b1' }, row(), 1);

    expect(mockUpdateBinderCard).toHaveBeenCalledWith('b1', 'item-1', { quantity: 4 });
    expect(result).toEqual({ ok: true, newQty: 4 });
  });

  it('binder −1 at quantity 1 deletes the inventory item', async () => {
    mockDeleteBinderCard.mockResolvedValue({ success: true, data: {} } as any);

    const result = await adjustRowQuantity({ kind: 'binder', binderId: 'b1' }, row({ qty: 1 }), -1);

    expect(mockDeleteBinderCard).toHaveBeenCalledWith('b1', 'item-1');
    expect(result).toEqual({ ok: true, newQty: 0 });
  });

  it('binder mutation without an itemId errors instead of guessing', async () => {
    const result = await adjustRowQuantity({ kind: 'binder', binderId: 'b1' }, row({ itemId: undefined }), 1);
    expect(result.ok).toBe(false);
    expect(mockUpdateBinderCard).not.toHaveBeenCalled();
  });

  it('wants +1 adds one copy, −1 removes one copy (server handles removal at zero)', async () => {
    mockAddWantsItem.mockResolvedValue({ success: true, data: {} } as any);
    mockRemoveWantsItem.mockResolvedValue({ success: true, data: {} } as any);

    await adjustRowQuantity({ kind: 'wants' }, row(), 1);
    expect(mockAddWantsItem).toHaveBeenCalledWith('pr1', 1);

    await adjustRowQuantity({ kind: 'wants' }, row(), -1);
    expect(mockRemoveWantsItem).toHaveBeenCalledWith('pr1', false, 1);
  });

  it('deck routes through the section title as the category', async () => {
    mockAddPrintings.mockResolvedValue({ success: true, data: {} } as any);
    mockRemovePrinting.mockResolvedValue({ success: true, data: {} } as any);

    await adjustRowQuantity({ kind: 'deck', publicId: 'pub-1' }, row(), 1, 'Inventory');
    expect(mockAddPrintings).toHaveBeenCalledWith('pub-1', [{ printingId: 'pr1', quantity: 1, category: 'inventory' }]);

    await adjustRowQuantity({ kind: 'deck', publicId: 'pub-1' }, row(), -1, 'Maindeck');
    expect(mockRemovePrinting).toHaveBeenCalledWith('pub-1', 'pr1', 'maindeck', 1);
  });

  it('surfaces the client error on failure', async () => {
    mockUpdateBinderCard.mockResolvedValue({ success: false, error: 'locked' } as any);
    const result = await adjustRowQuantity({ kind: 'binder', binderId: 'b1' }, row(), 1);
    expect(result).toEqual({ ok: false, error: 'locked' });
  });
});

describe('createBinderTarget', () => {
  it('creates the binder (trimmed name + derived unique slug — the API requires both)', async () => {
    mockCreateBinder.mockResolvedValue({ success: true, data: { _id: 'nb1', name: 'Trade Fodder' } } as any);

    const result = await createBinderTarget('  Trade Fodder  ', ['wizard']);

    expect(mockCreateBinder).toHaveBeenCalledWith({ name: 'Trade Fodder', slug: 'trade-fodder' });
    expect(result).toMatchObject({ ok: true, binder: { _id: 'nb1', name: 'Trade Fodder' } });
    expect((result as any).context).toContain('"Trade Fodder"');
    expect((result as any).context).toContain('add_to_binder');
  });

  it('tolerates the {binder: {...}} wire shape and an `id` field', async () => {
    mockCreateBinder.mockResolvedValue({ success: true, data: { binder: { id: 'nb2', name: 'X' } } } as any);

    const result = await createBinderTarget('X', []);

    expect(result).toMatchObject({ ok: true, binder: { _id: 'nb2', name: 'X' } });
  });

  it('suffixes the slug when the base is already taken', async () => {
    mockCreateBinder.mockResolvedValue({ success: true, data: { _id: 'nb3', name: 'Wizard' } } as any);

    await createBinderTarget('Wizard', ['wizard', 'pirate']);

    expect(mockCreateBinder).toHaveBeenCalledWith({ name: 'Wizard', slug: 'wizard-2' });
  });

  it('rejects an empty name without calling the API', async () => {
    const result = await createBinderTarget('   ', []);
    expect(result.ok).toBe(false);
    expect(mockCreateBinder).not.toHaveBeenCalled();
  });

  it('surfaces the client error on failure', async () => {
    mockCreateBinder.mockResolvedValue({ success: false, error: 'name taken' } as any);
    const result = await createBinderTarget('Dupe', []);
    expect(result).toEqual({ ok: false, error: 'name taken' });
  });
});

describe('swapRowPrinting', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    qty: 2, name: 'Pummel', itemId: 'item-1', priority: 'high',
    preview: { imageUrl: '', name: 'Pummel', printingId: 'old1' },
    ...over,
  }) as any;

  it('binder: swaps via the dedicated swap-printing endpoint (merges server-side)', async () => {
    mockSwapBinderCardPrinting.mockResolvedValue({ success: true, data: { merged: true } } as any);

    const result = await swapRowPrinting({ kind: 'binder', binderId: 'b1' }, row(), 'new1');

    expect(mockSwapBinderCardPrinting).toHaveBeenCalledWith('b1', 'item-1', 'new1');
    expect(result).toEqual({ ok: true });
  });

  it('binder without an itemId errors instead of guessing', async () => {
    const result = await swapRowPrinting({ kind: 'binder', binderId: 'b1' }, row({ itemId: undefined }), 'new1');
    expect(result.ok).toBe(false);
    expect(mockSwapBinderCardPrinting).not.toHaveBeenCalled();
  });

  it('wants: adds the new printing (qty + priority preserved) BEFORE removing the old — a failure duplicates rather than deletes', async () => {
    mockAddWantsItem.mockResolvedValue({ success: true, data: {} } as any);
    mockRemoveWantsItem.mockResolvedValue({ success: true, data: {} } as any);

    const result = await swapRowPrinting({ kind: 'wants' }, row(), 'new1');

    expect(mockAddWantsItem).toHaveBeenCalledWith('new1', 2, 'high');
    expect(mockRemoveWantsItem).toHaveBeenCalledWith('old1', true);
    expect(mockAddWantsItem.mock.invocationCallOrder[0]).toBeLessThan(mockRemoveWantsItem.mock.invocationCallOrder[0]);
    expect(result).toEqual({ ok: true });
  });

  it('wants: does not remove the old printing when the add fails', async () => {
    mockAddWantsItem.mockResolvedValue({ success: false, error: 'nope' } as any);

    const result = await swapRowPrinting({ kind: 'wants' }, row(), 'new1');

    expect(result).toEqual({ ok: false, error: 'nope' });
    expect(mockRemoveWantsItem).not.toHaveBeenCalled();
  });

  it('deck: routes the section title as the category', async () => {
    mockSwapDeckPrinting.mockResolvedValue({ success: true, data: {} } as any);

    const result = await swapRowPrinting({ kind: 'deck', publicId: 'pub-1' }, row(), 'new1', 'Equipment');

    expect(mockSwapDeckPrinting).toHaveBeenCalledWith('pub-1', 'old1', 'new1', 'equipment');
    expect(result).toEqual({ ok: true });
  });
});

describe('undoRowRemoval', () => {
  const removed = (over: Record<string, unknown> = {}) => ({
    qty: 1, name: 'Aether Dart', priority: 'high', forTrade: true,
    preview: { imageUrl: '', name: 'Aether Dart', printingId: 'pr9' },
    ...over,
  }) as any;

  it('binder: re-adds the removed printing (quantity + forTrade preserved)', async () => {
    mockAddCardsToBinder.mockResolvedValue({ success: true, data: {} } as any);

    const result = await undoRowRemoval({ kind: 'binder', binderId: 'b1' }, removed());

    expect(mockAddCardsToBinder).toHaveBeenCalledWith('b1', [
      { printingId: 'pr9', quantity: 1, forTrade: true },
    ]);
    expect(result).toEqual({ ok: true, name: 'Aether Dart' });
  });

  it('wants: re-adds with the original priority', async () => {
    mockAddWantsItem.mockResolvedValue({ success: true, data: {} } as any);

    await undoRowRemoval({ kind: 'wants' }, removed());

    expect(mockAddWantsItem).toHaveBeenCalledWith('pr9', 1, 'high');
  });

  it('deck: re-adds into the original section/category', async () => {
    mockAddPrintings.mockResolvedValue({ success: true, data: {} } as any);

    await undoRowRemoval({ kind: 'deck', publicId: 'pub-1' }, removed(), 'Equipment');

    expect(mockAddPrintings).toHaveBeenCalledWith('pub-1', [
      { printingId: 'pr9', quantity: 1, category: 'equipment' },
    ]);
  });

  it('surfaces the client error', async () => {
    mockAddWantsItem.mockResolvedValue({ success: false, error: 'down' } as any);
    const result = await undoRowRemoval({ kind: 'wants' }, removed());
    expect(result).toEqual({ ok: false, error: 'down' });
  });
});

describe('deck tile actions (move / delete-all / ownership)', () => {
  const row = (printingId: string, qty: number) =>
    ({ name: 'Card', qty, preview: { imageUrl: '', name: 'Card', printingId } }) as any;

  it('moveDeckRow removes ALL copies from the source category then re-adds them to the target', async () => {
    mockRemovePrinting.mockResolvedValue({ success: true, data: { success: true } } as any);
    mockAddPrintings.mockResolvedValue({ success: true, data: {} } as any);
    const out = await moveDeckRow('pub-1', row('pid_1', 3), 'Maindeck — Red', 'inventory');
    expect(out.ok).toBe(true);
    expect(mockRemovePrinting).toHaveBeenCalledWith('pub-1', 'pid_1', 'maindeck', 999999);
    expect(mockAddPrintings).toHaveBeenCalledWith('pub-1', [{ printingId: 'pid_1', quantity: 3, category: 'inventory' }]);
  });

  it('moveDeckRow surfaces the error and does not re-add when the removal fails', async () => {
    mockRemovePrinting.mockResolvedValue({ success: false, error: 'nope' } as any);
    const out = await moveDeckRow('pub-1', row('pid_1', 2), 'Inventory', 'maindeck');
    expect(out).toEqual({ ok: false, error: 'nope' });
    expect(mockAddPrintings).not.toHaveBeenCalled();
  });

  it('removeAllDeckCopies removes with the 999999 sentinel using the SOURCE section category', async () => {
    mockRemovePrinting.mockResolvedValue({ success: true, data: { success: true } } as any);
    const out = await removeAllDeckCopies('pub-1', row('pid_1', 3), 'Maindeck — Blue');
    expect(out.ok).toBe(true);
    expect(mockRemovePrinting).toHaveBeenCalledWith('pub-1', 'pid_1', 'maindeck', 999999);
  });

  it('fetchDeckOwnership maps owned/partial/missing into one printingId → {owned, needed} map', async () => {
    vi.mocked(decksClient.getInventoryComparison).mockResolvedValue({
      success: true,
      data: {
        owned: [{ printingId: 'a', owned: 3, needed: 3 }],
        partial: [{ printingId: 'b', owned: 1, needed: 3 }],
        missing: [{ printingId: 'c', needed: 2 }],
      },
    } as any);
    const map = await fetchDeckOwnership('pub-1');
    expect(map?.get('a')).toEqual({ owned: 3, needed: 3 });
    expect(map?.get('b')).toEqual({ owned: 1, needed: 3 });
    expect(map?.get('c')).toEqual({ owned: 0, needed: 2 });
  });

  it('fetchDeckOwnership returns null on failure (dots are best-effort)', async () => {
    vi.mocked(decksClient.getInventoryComparison).mockResolvedValue({ success: false, error: 'x' } as any);
    expect(await fetchDeckOwnership('pub-1')).toBeNull();
  });

  it('adjustRowQuantity resolves pitch-split and Bench section titles to real deck categories', async () => {
    mockAddPrintings.mockResolvedValue({ success: true, data: {} } as any);
    await adjustRowQuantity({ kind: 'deck', publicId: 'pub-1' }, row('pid_1', 2), 1, 'Maindeck — Red');
    expect(mockAddPrintings).toHaveBeenCalledWith('pub-1', [{ printingId: 'pid_1', quantity: 1, category: 'maindeck' }]);

    mockRemovePrinting.mockResolvedValue({ success: true, data: { success: true } } as any);
    await adjustRowQuantity({ kind: 'deck', publicId: 'pub-1' }, row('pid_1', 2), -1, 'Bench');
    expect(mockRemovePrinting).toHaveBeenCalledWith('pub-1', 'pid_1', 'benched', 1);
  });
});

describe('fetchLatestGameForDeck', () => {
  const game = (id: string, deckPublicId: string, playedAt: string) => ({
    id, deckPublicId, deckName: 'Teklosaucen', playerHero: 'teklovossen_esteemed_magnate',
    opponentHero: 'dash_io', result: 'win', playedAt,
  });

  it('returns the newest recorded game for THIS deck as an analyzable row', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: [
        game('g3', 'other-deck', '2026-07-10T10:00:00Z'),
        game('g2', 'pub-1', '2026-07-09T10:00:00Z'),
        game('g1', 'pub-1', '2026-07-01T10:00:00Z'),
      ] }),
    } as any);
    const row = await fetchLatestGameForDeck('pub-1');
    expect(row).toMatchObject({ resultId: 'g2', deckName: 'Teklosaucen', result: 'win', date: '2026-07-09' });
    vi.restoreAllMocks();
  });

  it('returns null when the deck has no recorded games', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: [game('g3', 'other-deck', '2026-07-10T10:00:00Z')] }),
    } as any);
    expect(await fetchLatestGameForDeck('pub-1')).toBeNull();
    vi.restoreAllMocks();
  });
});

describe('addSearchSelectionToBinder — wants auto-removal note', () => {
  it('carries a wants-removed note when the add consumed wants copies', async () => {
    mockAddCardsToBinder.mockResolvedValue({
      success: true,
      data: { wantsRemoved: [{ printingId: 'pr1', quantityRemoved: 2, cardName: 'Enlightened Strike' }] },
    } as any);

    const result = await addSearchSelectionToBinder('binder-9', selection() as any);

    expect(result).toEqual({
      ok: true,
      name: 'Enlightened Strike (Red)',
      note: '2 copies of Enlightened Strike removed from your wants list.',
    });
  });

  it('has no note when nothing was removed from wants', async () => {
    mockAddCardsToBinder.mockResolvedValue({ success: true, data: {} } as any);

    const result = await addSearchSelectionToBinder('binder-9', selection() as any);

    expect(result).toEqual({ ok: true, name: 'Enlightened Strike (Red)' });
  });
});

// The rail's pinned decks must be the SAME list the navbar's Decks menu shows
// — same endpoint, same params, same pinned→recent fallback, same default sort.
describe('fetchRailDecks', () => {
  const deck = (publicId: string, name: string, updatedAt: string, heroName?: string) => ({ publicId, name, updatedAt, heroName });

  it('asks the navbar\'s endpoint (5 pinned decks, falling back to recent)', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true, json: async () => ({ success: true, decks: [], hasPinned: false }),
    } as any);
    await fetchRailDecks();
    expect(spy.mock.calls[0][0]).toBe('/api/decks/user?limit=5&pinned=true');
  });

  it('returns the decks newest-updated first (the navbar default) with the pinned flag', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, hasPinned: true, decks: [
        deck('a', 'Older', '2026-10-01T00:00:00Z', 'dash i/o'),
        deck('b', 'Newer', '2026-11-01T00:00:00Z'),
      ] }),
    } as any);
    expect(await fetchRailDecks()).toEqual({
      hasPinned: true,
      decks: [
        { publicId: 'b', name: 'Newer', heroName: undefined },
        { publicId: 'a', name: 'Older', heroName: 'dash i/o' },
      ],
    });
  });

  it('degrades to an empty list on a failed or unsuccessful read', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, json: async () => ({ success: false, decks: [] }) } as any);
    expect(await fetchRailDecks()).toEqual({ decks: [], hasPinned: false });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    expect(await fetchRailDecks()).toEqual({ decks: [], hasPinned: false });
  });
});
