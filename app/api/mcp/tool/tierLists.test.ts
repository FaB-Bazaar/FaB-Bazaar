/**
 * Unit tests: the MCP tier-list tools (list_tier_lists, save_tier_list,
 * delete_tier_list). They proxy to /api/tier-lists with the caller's bearer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/mcp-fetch', () => ({
  getMcpApiBaseUrl: () => 'http://localhost:3000',
  mcpFetch: vi.fn(),
}));

import { listTierListsTool, saveTierListTool, deleteTierListTool } from './tierLists';
import { mcpFetch } from '@/lib/mcp-fetch';

const mockFetch = vi.mocked(mcpFetch);

function jsonResponse(body: any, ok = true, status = 200): Response {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
}

const LIST = {
  id: 'l1', name: 'Road to Nationals 2027 A', format: 'cc',
  tiers: [
    { label: 'Going To Win A Lot', color: 'red', heroes: ['kano_dracai_of_aether', 'ser_boltyn_breaker_of_dawn'] },
    { label: 'Not Going To Win Any', color: 'purple', heroes: [] },
  ],
};
const USER = { mcpToken: 'tok' };
const urlOf = (call: any[]) => String(call[0]);
const methodOf = (call: any[]) => call[1]?.method;
const bodyOf = (call: any[]) => JSON.parse(call[1]?.body ?? '{}');

beforeEach(() => { mockFetch.mockReset(); });

describe('list_tier_lists', () => {
  it('returns each list with its tiers, hero names and address', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: { lists: [LIST], heroes: {} } }));
    const result: any = await listTierListsTool.handler({}, USER);
    expect(result.success).toBe(true);
    expect(urlOf(mockFetch.mock.calls[0])).toBe('http://localhost:3000/api/tier-lists');
    expect(mockFetch.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer tok' });
    expect(result.data.lists).toEqual([{
      id: 'l1', name: 'Road to Nationals 2027 A', format: 'cc',
      url: 'https://fabbazaar.app/results?list=l1',
      tiers: [
        {
          label: 'Going To Win A Lot', color: 'red',
          heroes: [
            { id: 'kano_dracai_of_aether', name: 'Kano, Dracai of Aether' },
            { id: 'ser_boltyn_breaker_of_dawn', name: 'Ser Boltyn, Breaker of Dawn' },
          ],
        },
        { label: 'Not Going To Win Any', color: 'purple', heroes: [] },
      ],
    }]);
  });

  it('needs a signed-in caller', async () => {
    expect(await listTierListsTool.handler({})).toMatchObject({ success: false });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('save_tier_list', () => {
  it('creates a list when no id is given', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: LIST }, true, 201));
    const tiers = [{ label: 'Going To Win A Lot', heroes: ['Kano', 'Ser Boltyn'] }];
    const result: any = await saveTierListTool.handler({ name: LIST.name, tiers }, USER);
    expect(methodOf(mockFetch.mock.calls[0])).toBe('POST');
    expect(urlOf(mockFetch.mock.calls[0])).toBe('http://localhost:3000/api/tier-lists');
    expect(bodyOf(mockFetch.mock.calls[0])).toEqual({ name: LIST.name, tiers });
    expect(result.success).toBe(true);
    expect(result.data.list.url).toBe('https://fabbazaar.app/results?list=l1');
    expect(result.message).toContain('Kano, Dracai of Aether');
  });

  it('changes an existing list when an id is given, sending only what was passed', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: { ...LIST, name: 'B' } }));
    await saveTierListTool.handler({ id: 'l1', name: 'B' }, USER);
    expect(methodOf(mockFetch.mock.calls[0])).toBe('PATCH');
    expect(urlOf(mockFetch.mock.calls[0])).toBe('http://localhost:3000/api/tier-lists/l1');
    expect(bodyOf(mockFetch.mock.calls[0])).toEqual({ name: 'B' });
  });

  it('needs a name for a new list', async () => {
    expect(await saveTierListTool.handler({ tiers: [] }, USER)).toMatchObject({ success: false });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('passes on every hero the site could not place, and says nothing was saved', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(
      { error: '"Arakni" in Top: several heroes fit. Use one of: arakni_huntsman, arakni_marionette.' }, false, 400,
    ));
    const result: any = await saveTierListTool.handler({ name: 'x', tiers: [{ label: 'Top', heroes: ['Arakni'] }] }, USER);
    expect(result.success).toBe(false);
    expect(result.error).toContain('arakni_marionette');
    expect(result.error).toMatch(/nothing was saved/i);
  });
});

describe('delete_tier_list', () => {
  it('deletes the list by id', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ success: true, data: { id: 'l1' } }));
    const result: any = await deleteTierListTool.handler({ id: 'l1' }, USER);
    expect(methodOf(mockFetch.mock.calls[0])).toBe('DELETE');
    expect(urlOf(mockFetch.mock.calls[0])).toBe('http://localhost:3000/api/tier-lists/l1');
    expect(result.success).toBe(true);
  });

  it('needs an id', async () => {
    expect(await deleteTierListTool.handler({}, USER)).toMatchObject({ success: false });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
