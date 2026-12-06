/**
 * Unit tests: which wants list the owner page shows for a given ?list= value.
 * Lists are addressed by their ID (like binders), never by name.
 */
import { describe, it, expect } from 'vitest';
import { pickActiveList, wantsPageHref } from './active-list';

const main = { id: 'id-main', slug: 'main', name: 'Main', isDefault: true };
const cube = { id: 'id-cube', slug: 'cube', name: 'Cube', isDefault: false };
const kano = { id: 'id-kano', slug: 'kano-deck', name: 'Kano Deck', isDefault: false };

describe('pickActiveList', () => {
  it('shows the list whose ID is in the URL', () => {
    expect(pickActiveList([main, cube, kano], 'id-cube')).toBe(cube);
  });

  it('does not treat a list NAME in the URL as an address', () => {
    expect(pickActiveList([main, cube, kano], 'cube')).toBe(main);
    expect(pickActiveList([main, cube, kano], 'kano-deck')).toBe(main);
  });

  it('shows Main when the URL names no list', () => {
    expect(pickActiveList([cube, main, kano], null)).toBe(main);
    expect(pickActiveList([cube, main, kano], '')).toBe(main);
  });

  it('falls back to Main when the URL has an ID that is not one of the lists (deleted, someone else\'s)', () => {
    expect(pickActiveList([main, cube], 'id-gone')).toBe(main);
  });

  it('falls back to the first list if there is somehow no Main', () => {
    expect(pickActiveList([cube, kano], null)).toBe(cube);
  });

  it('returns null when there are no lists yet', () => {
    expect(pickActiveList([], 'id-cube')).toBeNull();
  });
});

describe('wantsPageHref', () => {
  it('keeps the plain /wants address for Main', () => {
    expect(wantsPageHref(main)).toBe('/wants');
  });

  it('addresses any other list by its ID', () => {
    expect(wantsPageHref(kano)).toBe('/wants?list=id-kano');
  });
});
