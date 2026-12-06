/**
 * Unit tests: which wants list the owner page shows for a given ?list= value.
 */
import { describe, it, expect } from 'vitest';
import { pickActiveList, wantsPageHref } from './active-list';

const main = { id: 'm', slug: 'main', name: 'Main', isDefault: true };
const cube = { id: 'c', slug: 'cube', name: 'Cube', isDefault: false };
const kano = { id: 'k', slug: 'kano-deck', name: 'Kano Deck', isDefault: false };

describe('pickActiveList', () => {
  it('shows the list named in the URL', () => {
    expect(pickActiveList([main, cube, kano], 'cube')).toBe(cube);
  });

  it('shows Main when the URL names no list', () => {
    expect(pickActiveList([cube, main, kano], null)).toBe(main);
    expect(pickActiveList([cube, main, kano], '')).toBe(main);
  });

  it('falls back to Main when the URL names a list that does not exist (deleted, mistyped)', () => {
    expect(pickActiveList([main, cube], 'gone')).toBe(main);
  });

  it('falls back to the first list if there is somehow no Main', () => {
    expect(pickActiveList([cube, kano], null)).toBe(cube);
  });

  it('returns null when there are no lists yet', () => {
    expect(pickActiveList([], 'cube')).toBeNull();
  });
});

describe('wantsPageHref', () => {
  it('keeps the plain /wants address for Main', () => {
    expect(wantsPageHref(main)).toBe('/wants');
  });

  it('names any other list in the address', () => {
    expect(wantsPageHref(kano)).toBe('/wants?list=kano-deck');
  });
});
