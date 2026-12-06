/**
 * Unit tests: which wants list an "add to wants" action lands on when the
 * surface does not ask (a heart on a card, a bulk-add bar…): the list the
 * user last chose to add to, else Main.
 */
import { describe, it, expect } from 'vitest';
import { resolveAddTarget, addedToWantsMessage } from './add-target';

const main = { id: 'id-main', name: 'Main', isDefault: true };
const cube = { id: 'id-cube', name: 'Cube', isDefault: false };
const kano = { id: 'id-kano', name: 'Kano Deck', isDefault: false };

describe('resolveAddTarget', () => {
  it('is Main when nothing was chosen', () => {
    expect(resolveAddTarget([main, cube], null)).toBe(main);
    expect(resolveAddTarget([cube, main], undefined)).toBe(main);
  });

  it('is the chosen list', () => {
    expect(resolveAddTarget([main, cube, kano], 'id-kano')).toBe(kano);
  });

  it('falls back to Main when the chosen list no longer exists', () => {
    expect(resolveAddTarget([main, cube], 'id-deleted')).toBe(main);
  });

  it('is null until the lists are known', () => {
    expect(resolveAddTarget([], 'id-kano')).toBeNull();
  });
});

describe('addedToWantsMessage', () => {
  it('stays the familiar wording for someone with one list', () => {
    expect(addedToWantsMessage(main, 1)).toBe('Added to your wants');
    expect(addedToWantsMessage(null, 1)).toBe('Added to your wants');
  });

  it('names the list for someone with several', () => {
    expect(addedToWantsMessage(kano, 3)).toBe('Added to Kano Deck');
    expect(addedToWantsMessage(main, 3)).toBe('Added to Main');
  });
});
