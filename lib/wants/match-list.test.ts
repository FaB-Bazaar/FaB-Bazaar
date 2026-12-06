/**
 * Unit tests: picking one of a user's wants lists from what a caller typed
 * (MCP tools, the Discord bot): an ID, or a name.
 */
import { describe, it, expect } from 'vitest';
import { matchWantsList } from './match-list';

const main = { id: 'id-main', name: 'Main', isDefault: true };
const kano = { id: 'id-kano', name: 'Kano Deck', isDefault: false };
const cube = { id: 'id-cube', name: 'Cube', isDefault: false };
const cube2 = { id: 'id-cube2', name: 'cube', isDefault: false };
const lists = [main, kano, cube];

describe('matchWantsList', () => {
  it('asks for no particular list when nothing was given', () => {
    expect(matchWantsList(lists, {})).toEqual({ ok: true, list: null });
    expect(matchWantsList(lists, { listName: '  ' })).toEqual({ ok: true, list: null });
  });

  it('finds a list by its ID', () => {
    expect(matchWantsList(lists, { listId: 'id-kano' })).toEqual({ ok: true, list: kano });
  });

  it('finds a list by name, ignoring case and surrounding spaces', () => {
    expect(matchWantsList(lists, { listName: ' kano deck ' })).toEqual({ ok: true, list: kano });
    expect(matchWantsList(lists, { listName: 'MAIN' })).toEqual({ ok: true, list: main });
  });

  it('prefers the ID when both are given', () => {
    expect(matchWantsList(lists, { listId: 'id-cube', listName: 'Kano Deck' })).toEqual({ ok: true, list: cube });
  });

  it('says which lists exist when the name matches none', () => {
    const result = matchWantsList(lists, { listName: 'Cubes' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('"Cubes"');
      expect(result.error).toContain('Main, Kano Deck, Cube');
    }
  });

  it('does not guess from a partial name', () => {
    expect(matchWantsList(lists, { listName: 'Kano' }).ok).toBe(false);
  });

  it('rejects an ID that is not one of the user\'s lists', () => {
    const result = matchWantsList(lists, { listId: 'id-someone-elses' });
    expect(result.ok).toBe(false);
  });

  it('asks for the ID when two lists share a name', () => {
    const result = matchWantsList([main, cube, cube2], { listName: 'Cube' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/more than one/i);
      expect(result.error).toContain('id-cube');
      expect(result.error).toContain('id-cube2');
    }
  });
});
