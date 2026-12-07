/**
 * Unit tests: which wants lists the navbar's Wants menu shows.
 * Same idea as binders and decks: pin the ones you want there; with nothing
 * pinned, the menu shows your lists.
 */
import { describe, it, expect } from 'vitest';
import { navWantsLists, NAV_WANTS_LIMIT } from './nav-lists';

const list = (name: string, extra: Partial<{ isDefault: boolean; pinnedInNav: boolean }> = {}) => ({
  id: `id-${name}`, name, isDefault: false, pinnedInNav: false, ...extra,
});
const main = list('Main', { isDefault: true });

describe('navWantsLists', () => {
  it('shows every list when none is pinned', () => {
    const lists = [main, list('Cube'), list('Kano')];
    expect(navWantsLists(lists)).toEqual({ shown: lists, hidden: 0, usingPins: false });
  });

  it('shows Main plus the pinned lists once any list is pinned', () => {
    const kano = list('Kano', { pinnedInNav: true });
    const result = navWantsLists([main, list('Cube'), kano, list('Old')]);
    expect(result.shown).toEqual([main, kano]);
    expect(result.hidden).toBe(2);
    expect(result.usingPins).toBe(true);
  });

  it('does not list Main twice when Main itself is pinned', () => {
    const pinnedMain = list('Main', { isDefault: true, pinnedInNav: true });
    expect(navWantsLists([pinnedMain, list('Cube')]).shown).toEqual([pinnedMain]);
  });

  it('caps a long unpinned menu and says how many are hidden', () => {
    const many = [main, ...Array.from({ length: 12 }, (_, i) => list(`L${i}`))];
    const result = navWantsLists(many);
    expect(result.shown).toHaveLength(NAV_WANTS_LIMIT);
    expect(result.shown[0]).toBe(main);
    expect(result.hidden).toBe(many.length - NAV_WANTS_LIMIT);
  });

  it('is empty before the lists load', () => {
    expect(navWantsLists([])).toEqual({ shown: [], hidden: 0, usingPins: false });
  });
});
