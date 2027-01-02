/**
 * The optional decklist on a tournament report: one of the writer's FaB Bazaar
 * decks, or a link to a list elsewhere (Fabrary).
 */
import { describe, it, expect } from 'vitest';
import { parseDecklistInput, decklistLinkView } from './decklist-link';

describe('parseDecklistInput', () => {
  it('is nothing for a blank box', () => {
    expect(parseDecklistInput('   ')).toEqual({ kind: 'none' });
  });

  it('takes a Fabrary link as a link', () => {
    expect(parseDecklistInput(' https://fabrary.net/decks/01JABCDEF ')).toEqual({ kind: 'link', url: 'https://fabrary.net/decks/01JABCDEF' });
  });

  it('adds https:// to a link pasted without it', () => {
    expect(parseDecklistInput('fabrary.net/decks/01JABCDEF')).toEqual({ kind: 'link', url: 'https://fabrary.net/decks/01JABCDEF' });
  });

  it('takes a FaB Bazaar deck link as that deck', () => {
    expect(parseDecklistInput('https://fabbazaar.app/decks/aB3_x-9')).toEqual({ kind: 'deck', deckId: 'aB3_x-9' });
    expect(parseDecklistInput('https://www.fabbazaar.app/decks/aB3_x-9/deprecated?tab=1')).toEqual({ kind: 'deck', deckId: 'aB3_x-9' });
    expect(parseDecklistInput('fabbazaar.app/decks/aB3_x-9')).toEqual({ kind: 'deck', deckId: 'aB3_x-9' });
  });

  it('rejects what is not a web link', () => {
    expect(parseDecklistInput('my deck')).toEqual({ kind: 'invalid' });
    expect(parseDecklistInput('javascript:alert(1)')).toEqual({ kind: 'invalid' });
    expect(parseDecklistInput('ftp://fabrary.net/x')).toEqual({ kind: 'invalid' });
    expect(parseDecklistInput('https://fabbazaar.app/decks')).toEqual({ kind: 'link', url: 'https://fabbazaar.app/decks' });
  });
});

describe('decklistLinkView', () => {
  it('names Fabrary for a Fabrary link', () => {
    expect(decklistLinkView({ type: 'decklist-block', exportUrl: 'https://fabrary.net/decks/01J' })).toEqual({
      url: 'https://fabrary.net/decks/01J', label: 'View the decklist on Fabrary',
    });
  });

  it('names the site for any other link', () => {
    expect(decklistLinkView({ type: 'decklist-block', exportUrl: 'https://www.example.com/list/1' })?.label).toBe('View the decklist on example.com');
  });

  it('is null when the block shows a deck itself, or has no usable link', () => {
    expect(decklistLinkView({ type: 'decklist-block', deckId: 'abc', exportUrl: 'https://fabrary.net/decks/01J' })).toBeNull();
    expect(decklistLinkView({ type: 'decklist-block', snapshot: { sections: [] }, exportUrl: 'https://fabrary.net/decks/01J' })).toBeNull();
    expect(decklistLinkView({ type: 'decklist-block', sections: '[{"label":"Core","cards":["3x Pummel"]}]', exportUrl: 'https://fabrary.net/decks/01J' })).toBeNull();
    expect(decklistLinkView({ type: 'decklist-block' })).toBeNull();
    expect(decklistLinkView({ type: 'decklist-block', exportUrl: 'javascript:alert(1)' })).toBeNull();
  });

  it('still links when the authored sections are the empty default', () => {
    expect(decklistLinkView({ type: 'decklist-block', sections: '[{"label":"Core","cards":[]}]', exportUrl: 'https://fabrary.net/decks/01J' })).not.toBeNull();
  });
});
