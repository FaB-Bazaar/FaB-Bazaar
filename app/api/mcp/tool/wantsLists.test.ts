/**
 * Unit tests: wants LISTS across the MCP tools.
 *  - list_wants_lists / create_wants_list
 *  - add_to_wants, remove_from_wants and get_wants take an optional list
 *    (by name or ID); without one they behave exactly as before
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/mcp-fetch', () => ({
  getMcpApiBaseUrl: () => 'http://localhost:3000',
  mcpFetch: vi.fn(),
}));

import { listWantsListsTool, createWantsListTool } from './wantsLists';
import { updateWantsTool } from './updateWants';
import { removeFromWantsTool } from './removeFromWants';
import { getWantsTool } from './getWants';
import { mcpFetch } from '@/lib/mcp-fetch';

const mockFetch = vi.mocked(mcpFetch);

function jsonResponse(body: any, ok = true, status = 200): Response {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
}

const LISTS = [
  { id: 'id-main', name: 'Main', slug: 'main', isDefault: true, itemCount: 13, totalQuantity: 30, visibility: { level: 'public' } },
  { id: 'id-kano', name: 'Kano Deck', slug: 'kano-deck', isDefault: false, itemCount: 4, totalQuantity: 9, visibility: { level: 'private' } },
];
const listsResponse = () => jsonResponse({ success: true, data: LISTS });
const USER = { mcpToken: 'tok' };

const urlOf = (call: any[]) => String(call[0]);
const bodyOf = (call: any[]) => JSON.parse(call[1]?.body ?? '{}');

beforeEach(() => {
  mockFetch.mockReset();
});

describe('list_wants_lists', () => {
  it('returns each list with its counts, visibility and address', async () => {
    mockFetch.mockResolvedValueOnce(listsResponse());

    const result: any = await listWantsListsTool.handler({}, USER);

    expect(result.success).toBe(true);
    expect(urlOf(mockFetch.mock.calls[0])).toBe('http://localhost:3000/api/wants/lists');
    expect(result.data.lists).toEqual([
      { id: 'id-main', name: 'Main', kind: 'wants', isDefault: true, cards: 13, copies: 30, visibility: 'public', url: 'https://fabbazaar.app/wants/list/id-main' },
      { id: 'id-kano', name: 'Kano Deck', kind: 'wants', isDefault: false, cards: 4, copies: 9, visibility: 'private', url: 'https://fabbazaar.app/wants/list/id-kano' },
    ]);
    expect(result.message).toContain('Kano Deck');
  });

  it('fails without a token', async () => {
    const result: any = await listWantsListsTool.handler({}, {});
    expect(result.success).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('create_wants_list', () => {
  it('creates a public list by default', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: { id: 'id-new', name: 'Cube', isDefault: false, visibility: { level: 'public' } } }));

    const result: any = await createWantsListTool.handler({ name: 'Cube' }, USER);

    expect(result.success).toBe(true);
    expect(urlOf(mockFetch.mock.calls[0])).toBe('http://localhost:3000/api/wants/lists');
    expect(mockFetch.mock.calls[0][1]?.method).toBe('POST');
    expect(bodyOf(mockFetch.mock.calls[0])).toEqual({ name: 'Cube' });
    expect(result.data.list).toMatchObject({ id: 'id-new', name: 'Cube', url: 'https://fabbazaar.app/wants/list/id-new' });
  });

  it('creates a buy list when asked — public, like any new list', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: { id: 'id-new', name: 'Buying', isDefault: false, kind: 'buylist', visibility: { level: 'public' } } }));

    const result: any = await createWantsListTool.handler({ name: 'Buying', kind: 'buylist' }, USER);

    expect(bodyOf(mockFetch.mock.calls[0])).toEqual({ name: 'Buying', kind: 'buylist' });
    expect(result.data.list).toMatchObject({ kind: 'buylist', visibility: 'public' });
    expect(result.message).toContain('buy list');
  });

  it('creates a private list when asked, of either kind', async () => {
    mockFetch.mockResolvedValue(jsonResponse({ success: true, data: { id: 'id-new', name: 'X', isDefault: false, kind: 'wants', visibility: { level: 'private' } } }));

    await createWantsListTool.handler({ name: 'Secret', private: true }, USER);
    expect(bodyOf(mockFetch.mock.calls[0])).toEqual({ name: 'Secret', visibility: { level: 'private' } });

    await createWantsListTool.handler({ name: 'Secret buys', kind: 'buylist', private: true }, USER);
    expect(bodyOf(mockFetch.mock.calls[1])).toEqual({ name: 'Secret buys', kind: 'buylist', visibility: { level: 'private' } });
  });

  it('refuses an unknown kind without calling the API', async () => {
    const result: any = await createWantsListTool.handler({ name: 'X', kind: 'auction' }, USER);
    expect(result.success).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('needs a name', async () => {
    const result: any = await createWantsListTool.handler({ name: '  ' }, USER);
    expect(result.success).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('add_to_wants on a buy list', () => {
  const BUY = { id: 'id-buy', name: 'Buying', slug: 'buying', isDefault: false, kind: 'buylist', itemCount: 0, totalQuantity: 0, visibility: { level: 'public' } };
  const withBuyList = () => jsonResponse({ success: true, data: [...LISTS, BUY] });
  const added = () => jsonResponse({ success: true, results: [], summary: {} });
  const printings = [{ printingId: 'p1' }, { printingId: 'p2' }];

  it('prices new cards at 85% of TCG Low when no price is given', async () => {
    mockFetch.mockResolvedValueOnce(withBuyList()).mockResolvedValueOnce(added());

    await updateWantsTool.handler({ mode: 'confirm', printings, listName: 'Buying' }, USER);

    const body = bodyOf(mockFetch.mock.calls[1]);
    expect(body.wantsListId).toBe('id-buy');
    // only for cards new to the list: a card already there keeps its price
    expect(body.offerIfNew).toEqual({ mode: 'percent', value: 85 });
    expect(body).not.toHaveProperty('offer');
    expect(body.printings.every((p: any) => !('offer' in p))).toBe(true);
  });

  it('uses the price or percent given for the whole call', async () => {
    mockFetch.mockResolvedValueOnce(withBuyList()).mockResolvedValueOnce(added());
    await updateWantsTool.handler({ mode: 'confirm', printings, listName: 'Buying', percentOfTcgLow: 70 }, USER);
    expect(bodyOf(mockFetch.mock.calls[1]).offer).toEqual({ mode: 'percent', value: 70 });
    expect(bodyOf(mockFetch.mock.calls[1])).not.toHaveProperty('offerIfNew');
  });

  it('a card can carry its own fixed price; the others keep the default', async () => {
    mockFetch.mockResolvedValueOnce(withBuyList()).mockResolvedValueOnce(added());
    await updateWantsTool.handler(
      { mode: 'confirm', listName: 'Buying', printings: [{ printingId: 'p1', price: 12.5 }, { printingId: 'p2' }] },
      USER
    );
    const body = bodyOf(mockFetch.mock.calls[1]);
    expect(body.printings[0].offer).toEqual({ mode: 'fixed', value: 12.5 });
    expect(body.printings[1]).not.toHaveProperty('offer');
    expect(body.offerIfNew).toEqual({ mode: 'percent', value: 85 });
  });

  it('shows the price in the preview', async () => {
    mockFetch.mockResolvedValueOnce(withBuyList());
    const result: any = await updateWantsTool.handler(
      { mode: 'preview', listName: 'Buying', printings: [{ printingId: 'p1', price: 12.5 }, { printingId: 'p2' }] },
      USER
    );
    expect(result.printings[0].paying).toBe('$12.50');
    expect(result.printings[1].paying).toBe('85% of TCG Low');
  });

  it('refuses a price and a percent together, and nonsense numbers, adding nothing', async () => {
    for (const bad of [{ price: 5, percentOfTcgLow: 80 }, { price: -1 }, { percentOfTcgLow: 0 }]) {
      mockFetch.mockReset();
      mockFetch.mockResolvedValueOnce(withBuyList());
      const result: any = await updateWantsTool.handler({ mode: 'confirm', printings, listName: 'Buying', ...bad }, USER);
      expect(result.success).toBe(false);
      expect(mockFetch).toHaveBeenCalledTimes(1); // only the list lookup
    }
  });

  it('refuses a price on a wants list, adding nothing', async () => {
    mockFetch.mockResolvedValueOnce(withBuyList());
    const result: any = await updateWantsTool.handler({ mode: 'confirm', printings, listName: 'Kano Deck', price: 5 }, USER);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/buy list/i);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('sends no price at all to a wants list', async () => {
    mockFetch.mockResolvedValueOnce(withBuyList()).mockResolvedValueOnce(added());
    await updateWantsTool.handler({ mode: 'confirm', printings, listName: 'Kano Deck' }, USER);
    const body = bodyOf(mockFetch.mock.calls[1]);
    expect(body).not.toHaveProperty('offer');
    expect(body).not.toHaveProperty('offerIfNew');
  });
});

describe('add_to_wants', () => {
  const printings = [{ printingId: 'p1', quantity: 2 }];

  it('adds to the named list', async () => {
    mockFetch
      .mockResolvedValueOnce(listsResponse())
      .mockResolvedValueOnce(jsonResponse({ success: true, results: [], summary: {} }));

    const result: any = await updateWantsTool.handler({ mode: 'confirm', printings, listName: 'kano deck' }, USER);

    expect(urlOf(mockFetch.mock.calls[1])).toBe('http://localhost:3000/api/wants/add');
    expect(bodyOf(mockFetch.mock.calls[1]).wantsListId).toBe('id-kano');
    expect(result.message).toContain('Kano Deck');
  });

  it('names the list in the preview without adding anything', async () => {
    mockFetch.mockResolvedValueOnce(listsResponse());

    const result: any = await updateWantsTool.handler({ mode: 'preview', printings, listId: 'id-kano' }, USER);

    expect(mockFetch).toHaveBeenCalledTimes(1); // only the list lookup
    expect(result.mode).toBe('preview');
    expect(result.message).toContain('Kano Deck');
  });

  it('refuses an unknown list and says which exist, adding nothing', async () => {
    mockFetch.mockResolvedValueOnce(listsResponse());

    const result: any = await updateWantsTool.handler({ mode: 'confirm', printings, listName: 'Nope' }, USER);

    expect(result.success).toBe(false);
    expect(result.error).toContain('Main, Kano Deck');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('with no list given, calls only the add endpoint and names no list', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, results: [], summary: {} }));

    await updateWantsTool.handler({ mode: 'confirm', printings }, USER);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(urlOf(mockFetch.mock.calls[0])).toBe('http://localhost:3000/api/wants/add');
    expect(bodyOf(mockFetch.mock.calls[0])).not.toHaveProperty('wantsListId');
  });

  it('declares the list parameters', () => {
    const props = (updateWantsTool.parameters as any).properties;
    expect(props.listName?.type).toBe('string');
    expect(props.listId?.type).toBe('string');
  });
});

describe('remove_from_wants', () => {
  it('removes from the named list', async () => {
    mockFetch
      .mockResolvedValueOnce(listsResponse())
      .mockResolvedValueOnce(jsonResponse({ success: true, results: [{ printingId: 'p1', success: true }] }));

    await removeFromWantsTool.handler({ printings: [{ printingId: 'p1', removeAll: true }], listName: 'Kano Deck' }, USER);

    expect(urlOf(mockFetch.mock.calls[1])).toBe('http://localhost:3000/api/wants/remove');
    expect(bodyOf(mockFetch.mock.calls[1]).wantsListId).toBe('id-kano');
  });

  it('with no list given, calls only the remove endpoint', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, results: [{ printingId: 'p1', success: true }] }));

    await removeFromWantsTool.handler({ printings: [{ printingId: 'p1', removeAll: true }] }, USER);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(bodyOf(mockFetch.mock.calls[0])).not.toHaveProperty('wantsListId');
  });
});

describe('get_wants', () => {
  const wantsResponse = () => jsonResponse({ success: true, wantsList: { cards: [], name: 'x' }, pagination: { page: 1, totalPages: 1, total: 0, limit: 100 } });

  it('reads one list when it is named', async () => {
    mockFetch.mockResolvedValueOnce(listsResponse()).mockResolvedValueOnce(wantsResponse());

    await getWantsTool.handler({ listName: 'Kano Deck' }, USER);

    const url = new URL(urlOf(mockFetch.mock.calls[1]));
    expect(url.pathname).toBe('/api/wants/get');
    expect(url.searchParams.get('listId')).toBe('id-kano');
  });

  it('with no list given, reads every list (no listId, no lookup)', async () => {
    mockFetch.mockResolvedValueOnce(wantsResponse());

    await getWantsTool.handler({}, USER);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(new URL(urlOf(mockFetch.mock.calls[0])).searchParams.has('listId')).toBe(false);
  });
});
