/**
 * Unit tests: "make a wants list from this deck's missing cards" — what to
 * call the list, and not making a second one for the same deck.
 */
import { describe, it, expect } from 'vitest';
import { planDeckWantsList } from './deck-wants-list';

const main = { id: 'id-main', name: 'Main' };
const kano = { id: 'id-kano', name: 'Kano Blitz' };

describe('planDeckWantsList', () => {
  it('names the new list after the deck', () => {
    expect(planDeckWantsList('Kano Blitz', [main])).toEqual({ kind: 'create', name: 'Kano Blitz' });
  });

  it('trims the name and keeps it to a sensible length', () => {
    expect(planDeckWantsList('  Kano  ', [main])).toEqual({ kind: 'create', name: 'Kano' });
    const plan = planDeckWantsList('x'.repeat(200), [main]);
    expect(plan.kind === 'create' && plan.name.length).toBe(60);
  });

  it('falls back to "Deck wants" for a deck with no name', () => {
    expect(planDeckWantsList('   ', [main])).toEqual({ kind: 'create', name: 'Deck wants' });
  });

  it('points at the existing list instead of making a second one for the same deck', () => {
    expect(planDeckWantsList('kano blitz', [main, kano])).toEqual({ kind: 'exists', list: kano });
  });
});
