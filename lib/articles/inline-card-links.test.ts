/**
 * The card links in a piece of article text, and swapping the printing one of
 * them points at (the editor's "change pitch / change printing").
 */
import { describe, it, expect } from 'vitest';
import { listInlineCardLinks, replaceInlineCardPrinting, removeInlineCardLink, setInlineCardPitch, labelWithPitch } from './inline-card-links';

const text = 'A <InlineCard printingId="zip-red">Zipper Hit</InlineCard> then <InlineCard printingId="cnc">CnC</InlineCard>, and <InlineCard printingId="zip-red">Zipper Hit</InlineCard> again.';

describe('listInlineCardLinks', () => {
  it('lists every link in order, repeats included', () => {
    expect(listInlineCardLinks(text)).toEqual([
      { printingId: 'zip-red', label: 'Zipper Hit' },
      { printingId: 'cnc', label: 'CnC' },
      { printingId: 'zip-red', label: 'Zipper Hit' },
    ]);
  });

  it('finds nothing in plain text', () => {
    expect(listInlineCardLinks('Just words, and a <CardImage printingId="x" />.')).toEqual([]);
  });
});

describe('replaceInlineCardPrinting', () => {
  it('changes only the link at that position, keeping its words', () => {
    const result = replaceInlineCardPrinting(text, 2, 'zip-blue');

    expect(listInlineCardLinks(result)).toEqual([
      { printingId: 'zip-red', label: 'Zipper Hit' },
      { printingId: 'cnc', label: 'CnC' },
      { printingId: 'zip-blue', label: 'Zipper Hit' },
    ]);
    expect(result.replace('zip-blue', 'zip-red')).toBe(text);
  });

  it('leaves the text alone for a position that is not there or an unsafe id', () => {
    expect(replaceInlineCardPrinting(text, 9, 'zip-blue')).toBe(text);
    expect(replaceInlineCardPrinting(text, 0, 'x"><script>')).toBe(text);
  });
});

describe('removeInlineCardLink', () => {
  it('turns the link at that position back into plain words', () => {
    expect(removeInlineCardLink(text, 1)).toBe(
      'A <InlineCard printingId="zip-red">Zipper Hit</InlineCard> then CnC, and <InlineCard printingId="zip-red">Zipper Hit</InlineCard> again.',
    );
  });

  it('leaves the text alone for a position that is not there', () => {
    expect(removeInlineCardLink(text, 9)).toBe(text);
  });
});

describe('labelWithPitch', () => {
  it('adds the colour after the words', () => {
    expect(labelWithPitch('zipper hit', 3)).toBe('zipper hit (blue)');
  });

  it('swaps a colour that is already there, wherever the writer put it', () => {
    expect(labelWithPitch('zipper hit (red)', 3)).toBe('zipper hit (blue)');
    expect(labelWithPitch('Zipper Hit (Red)', 2)).toBe('Zipper Hit (yellow)');
    expect(labelWithPitch('red Pummel', 3)).toBe('blue Pummel');
    expect(labelWithPitch('Red Pummel', 2)).toBe('Yellow Pummel');
  });
});

describe('setInlineCardPitch', () => {
  it('points that one link at the new printing and says the colour in its words', () => {
    const result = setInlineCardPitch(text, 2, 'zip-blue', 3);

    expect(listInlineCardLinks(result)).toEqual([
      { printingId: 'zip-red', label: 'Zipper Hit' },
      { printingId: 'cnc', label: 'CnC' },
      { printingId: 'zip-blue', label: 'Zipper Hit (blue)' },
    ]);
  });

  it('leaves the text alone for a position that is not there or an unsafe id', () => {
    expect(setInlineCardPitch(text, 9, 'zip-blue', 3)).toBe(text);
    expect(setInlineCardPitch(text, 0, 'x"><script>', 3)).toBe(text);
  });
});
