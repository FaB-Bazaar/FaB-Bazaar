/**
 * Unit tests: the Discord bot's "add to wants" when the user has more than
 * one wants list. One list → added straight away, exactly as before. Several
 * → the bot asks which list, then adds to the one picked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/services', () => ({
  userService: { findByDiscordId: vi.fn() },
  binderService: { getUserBindersWithStats: vi.fn() },
  wantsService: { listWantsLists: vi.fn() },
}));

import { addPrintingToWants, WANTS_LIST_SELECT_ACTION } from './cardActions.js';
import { userService, wantsService } from '@/lib/services';

const mockFindByDiscordId = vi.mocked(userService.findByDiscordId);
const mockListLists = vi.mocked(wantsService.listWantsLists);

const MAIN = { id: 'id-main', name: 'Main', isDefault: true, itemCount: 13 };
const KANO = { id: 'id-kano', name: 'Kano Deck', isDefault: false, itemCount: 4 };

const realFetch = global.fetch;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_APP_URL = 'https://fabbazaar.app';
  mockFindByDiscordId.mockResolvedValue({ success: true, data: { _id: 'user-1', username: 'rob' } } as any);
  fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true }) });
  global.fetch = fetchMock as any;
});

afterEach(() => {
  global.fetch = realFetch;
});

const sentBody = () => JSON.parse(fetchMock.mock.calls[0][1].body);

describe('addPrintingToWants', () => {
  it('with one list, adds straight away and names no list (unchanged)', async () => {
    mockListLists.mockResolvedValue({ success: true, data: [MAIN] } as any);

    const response = await addPrintingToWants('discord-1', 'printing-1', 'Pummel');
    const json = await response.json();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://fabbazaar.app/api/wants/add');
    expect(sentBody()).not.toHaveProperty('wantsListId');
    expect(json.data.content).toContain('**Pummel** added to your wants list');
  });

  it('with several lists, asks which one instead of adding', async () => {
    mockListLists.mockResolvedValue({ success: true, data: [MAIN, KANO] } as any);

    const response = await addPrintingToWants('discord-1', 'printing-1', 'Pummel');
    const json = await response.json();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(json.data.content).toContain('**Pummel**');
    const select = json.data.components[0].components[0];
    expect(select.custom_id).toBe(`${WANTS_LIST_SELECT_ACTION}:printing-1`);
    expect(select.custom_id.length).toBeLessThanOrEqual(100);
    expect(select.options).toEqual([
      { label: 'Main', value: 'id-main', description: '13 cards' },
      { label: 'Kano Deck', value: 'id-kano', description: '4 cards' },
    ]);
  });

  it('adds to the list that was picked and names it', async () => {
    mockListLists.mockResolvedValue({ success: true, data: [MAIN, KANO] } as any);

    const response = await addPrintingToWants('discord-1', 'printing-1', 'Pummel', 'id-kano');
    const json = await response.json();

    expect(sentBody().wantsListId).toBe('id-kano');
    expect(json.data.content).toContain('**Pummel** added to your **Kano Deck** wants list');
  });

  it('still adds (to Main) when the lists cannot be loaded', async () => {
    mockListLists.mockResolvedValue({ success: false, error: 'boom' } as any);

    const response = await addPrintingToWants('discord-1', 'printing-1', 'Pummel');
    const json = await response.json();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentBody()).not.toHaveProperty('wantsListId');
    expect(json.data.content).toContain('added to your wants list');
  });

  it('refuses a picked list that is not the user\'s', async () => {
    mockListLists.mockResolvedValue({ success: true, data: [MAIN, KANO] } as any);

    const response = await addPrintingToWants('discord-1', 'printing-1', 'Pummel', 'id-someone-elses');
    const json = await response.json();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.stringify(json)).toMatch(/list/i);
  });
});
