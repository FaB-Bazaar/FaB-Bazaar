/**
 * Unit tests: the current "adding to" wants list for code that is NOT a React
 * component (Volzar quick actions): the remembered choice, checked against
 * the user's real lists.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { currentWantsAddTarget, resetWantsListsCache } from './add-target-client';

const LISTS = [
  { id: 'id-main', name: 'Main', isDefault: true },
  { id: 'id-kano', name: 'Kano Deck', isDefault: false },
];

const realFetch = global.fetch;
let stored: string | null;

function serveLists(lists: unknown[] | null) {
  global.fetch = vi.fn().mockResolvedValue({
    json: async () => (lists ? { success: true, data: lists } : { success: false, error: 'nope' }),
  }) as any;
}

beforeEach(() => {
  stored = null;
  resetWantsListsCache();
  vi.stubGlobal('localStorage', { getItem: () => stored, setItem: () => {}, removeItem: () => {} });
});

afterEach(() => {
  global.fetch = realFetch;
  vi.unstubAllGlobals();
});

describe('currentWantsAddTarget', () => {
  it('is the default behaviour (no list id) when nothing was chosen', async () => {
    serveLists(LISTS);
    expect(await currentWantsAddTarget()).toEqual({ listId: undefined, name: 'Main', hasChoice: true });
  });

  it('is the chosen list', async () => {
    serveLists(LISTS);
    stored = 'id-kano';
    expect(await currentWantsAddTarget()).toEqual({ listId: 'id-kano', name: 'Kano Deck', hasChoice: true });
  });

  it('falls back to Main when the chosen list was deleted', async () => {
    serveLists(LISTS);
    stored = 'id-gone';
    expect(await currentWantsAddTarget()).toEqual({ listId: undefined, name: 'Main', hasChoice: true });
  });

  it('offers no choice to someone with a single list', async () => {
    serveLists([LISTS[0]]);
    expect(await currentWantsAddTarget()).toEqual({ listId: undefined, name: 'Main', hasChoice: false });
  });

  it('names no list when the lists cannot be loaded, so the add still goes to the default', async () => {
    serveLists(null);
    stored = 'id-kano';
    expect(await currentWantsAddTarget()).toEqual({ listId: undefined, name: undefined, hasChoice: false });
  });
});
