import { describe, it, expect } from 'vitest';
import { deckSizeLabel } from './deck-size-label';

describe('deckSizeLabel', () => {
  it('breaks the deck down like its sections, with the total', () => {
    expect(deckSizeLabel({ equipment: 5, library: 66, inventory: 9 }))
      .toBe('5 equipment & weapons + 66 library + 9 inventory (80 total)');
  });

  it('leaves out an empty zone', () => {
    expect(deckSizeLabel({ equipment: 5, library: 66, inventory: 0 })).toBe('5 equipment & weapons + 66 library (71 total)');
    expect(deckSizeLabel({ equipment: 0, library: 60, inventory: 8 })).toBe('60 library + 8 inventory (68 total)');
  });

  it('needs no total for a single zone', () => {
    expect(deckSizeLabel({ equipment: 0, library: 60, inventory: 0 })).toBe('60 library');
  });

  it('says "0 cards" for an empty deck', () => {
    expect(deckSizeLabel({ equipment: 0, library: 0, inventory: 0 })).toBe('0 cards');
  });
});
