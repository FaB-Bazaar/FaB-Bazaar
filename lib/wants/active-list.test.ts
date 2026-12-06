/**
 * Unit tests: which wants list the owner's page shows, and each list's
 * address. Like binders, a list has ONE address — /wants/list/<id> — for its
 * owner and for visitors, by ID and never by name. /wants is the owner's
 * shortcut to their Main list.
 */
import { describe, it, expect } from 'vitest';
import { pickActiveList, wantsPageHref, wantsListShareHref } from './active-list';

const main = { id: 'id-main', slug: 'main', name: 'Main', isDefault: true };
const cube = { id: 'id-cube', slug: 'cube', name: 'Cube', isDefault: false };
const kano = { id: 'id-kano', slug: 'kano-deck', name: 'Kano Deck', isDefault: false };

describe('pickActiveList', () => {
  it('shows the list whose ID was asked for', () => {
    expect(pickActiveList([main, cube, kano], 'id-cube')).toBe(cube);
  });

  it('does not treat a list NAME as an address', () => {
    expect(pickActiveList([main, cube, kano], 'cube')).toBe(main);
    expect(pickActiveList([main, cube, kano], 'kano-deck')).toBe(main);
  });

  it('shows Main when no list is asked for (/wants)', () => {
    expect(pickActiveList([cube, main, kano], null)).toBe(main);
    expect(pickActiveList([cube, main, kano], '')).toBe(main);
  });

  it('falls back to Main when the ID is not one of the lists (deleted, someone else\'s)', () => {
    expect(pickActiveList([main, cube], 'id-gone')).toBe(main);
  });

  it('falls back to the first list if there is somehow no Main', () => {
    expect(pickActiveList([cube, kano], null)).toBe(cube);
  });

  it('returns null when there are no lists yet', () => {
    expect(pickActiveList([], 'id-cube')).toBeNull();
  });
});

describe('wantsPageHref (where the owner goes when they pick a list)', () => {
  it('keeps the plain /wants address for Main', () => {
    expect(wantsPageHref(main)).toBe('/wants');
  });

  it('sends any other list to its own address', () => {
    expect(wantsPageHref(kano)).toBe('/wants/list/id-kano');
  });
});

describe('wantsListShareHref (the address anyone can open)', () => {
  it('is the list\'s own address, by ID', () => {
    expect(wantsListShareHref(kano)).toBe('/wants/list/id-kano');
  });

  it('gives Main its own address too — /wants only works for the owner', () => {
    expect(wantsListShareHref(main)).toBe('/wants/list/id-main');
  });
});
