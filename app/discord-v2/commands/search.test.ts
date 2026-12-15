/**
 * /search routing: an exact card keeps the original printings view; anything
 * else goes to the fallback (shorthand / part of a name / plain English).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../utils.js', () => ({ showCardPrintings: vi.fn() }));
vi.mock('./searchFallback.js', () => ({ searchFallback: vi.fn() }));

import { handleSearchCommand } from './search.js';
import { showCardPrintings } from '../utils.js';
import { searchFallback } from './searchFallback.js';

const mockFetch = vi.fn();
const body = { member: { user: { id: 'discord-1' } } };
const search = (name: string) => handleSearchCommand(body, [{ name: 'name', value: name }]);
const apiReturns = (printings: unknown[]) =>
  mockFetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true, data: { printings } }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', mockFetch);
  vi.mocked(showCardPrintings).mockResolvedValue({ content: 'printings', components: [] } as any);
  vi.mocked(searchFallback).mockResolvedValue('FALLBACK' as any);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('/search', () => {
  it('an exact card name still shows its printings right away', async () => {
    apiReturns([{ card_unique_id: 'c1', name: 'Command and Conquer', color: 'red' }]);
    const json = await (await search('Command and Conquer') as Response).json();
    expect(json.type).toBe(4);
    expect(json.data.content).toBe('printings');
    expect(searchFallback).not.toHaveBeenCalled();
  });

  it('an exact name in several pitches still shows the card picker', async () => {
    apiReturns([{ card_unique_id: 'c1', name: 'Pummel', color: 'red' }, { card_unique_id: 'c2', name: 'Pummel', color: 'blue' }]);
    const json = await (await search('pummel') as Response).json();
    expect(json.data.components[0].components[0].custom_id).toBe('search_card_select:pummel');
    expect(searchFallback).not.toHaveBeenCalled();
  });

  it('no exact card → the fallback, with the text as typed', async () => {
    apiReturns([]);
    expect(await search('blue block 3 that Levia can play')).toBe('FALLBACK');
    expect(searchFallback).toHaveBeenCalledWith(body, 'blue block 3 that Levia can play');
  });

  it('an unknown collector number stays a plain "not found", never a Volzar question', async () => {
    apiReturns([]);
    const json = await (await search('WTR999') as Response).json();
    expect(json.data.content).toContain('No cards found');
    expect(searchFallback).not.toHaveBeenCalled();
  });
});
