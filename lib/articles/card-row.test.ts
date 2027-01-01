import { describe, it, expect } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { compileMDX } from 'next-mdx-remote/rsc';
import { renderToStaticMarkup } from 'react-dom/server';
import { ARTICLE_MDX_OPTIONS } from './mdx-options';
import {
  CARD_ROW_SIZES,
  DEFAULT_CARD_ROW_SIZE,
  buildCardRowMdx,
  cardImageWidth,
  cardRowStyle,
  normalizeCardRowSize,
} from './card-row';

describe('card row sizes', () => {
  it('offers small, medium and large, smallest first', () => {
    expect(Object.keys(CARD_ROW_SIZES)).toEqual(['small', 'medium', 'large']);
    expect(CARD_ROW_SIZES.small).toBeLessThan(CARD_ROW_SIZES.medium);
    expect(CARD_ROW_SIZES.medium).toBeLessThan(CARD_ROW_SIZES.large);
  });

  it('reads a size an author typed by hand, whatever its case', () => {
    expect(normalizeCardRowSize('Small')).toBe('small');
    expect(normalizeCardRowSize(' large ')).toBe('large');
  });

  it('has no size for a missing or unknown value', () => {
    expect(normalizeCardRowSize(undefined)).toBeNull();
    expect(normalizeCardRowSize('huge')).toBeNull();
  });
});

describe('cardRowStyle (what a row hands down to its images)', () => {
  it('sets the image width for a sized row', () => {
    expect(cardRowStyle('small')).toEqual({ '--card-image-width': `${CARD_ROW_SIZES.small}px` });
  });

  it('sets nothing for a row without a size, so older rows render as before', () => {
    expect(cardRowStyle(undefined)).toBeUndefined();
    expect(cardRowStyle('huge')).toBeUndefined();
  });
});

describe('cardImageWidth', () => {
  it('uses its own size when it has one', () => {
    expect(cardImageWidth('large')).toBe(`${CARD_ROW_SIZES.large}px`);
  });

  it('otherwise follows the row, falling back to the default size outside one', () => {
    expect(cardImageWidth(undefined)).toBe(
      `var(--card-image-width, ${CARD_ROW_SIZES[DEFAULT_CARD_ROW_SIZE]}px)`,
    );
  });
});

describe('buildCardRowMdx (what the editor inserts)', () => {
  const cards = [
    { printingId: 'GgpRCFRQJWGhfJNKMJGqH', name: "Maxx 'The Hype' Nitro" },
    { printingId: '6wwnFzmbdnkKmHMwqGCCJ', name: 'Hyper Driver' },
  ];

  it('writes one CardImage per card inside a sized CardRow', () => {
    expect(buildCardRowMdx(cards, 'small')).toBe(
      [
        '<CardRow size="small">',
        '  <CardImage printingId="GgpRCFRQJWGhfJNKMJGqH" name="Maxx \'The Hype\' Nitro" />',
        '  <CardImage printingId="6wwnFzmbdnkKmHMwqGCCJ" name="Hyper Driver" />',
        '</CardRow>',
      ].join('\n'),
    );
  });

  it('writes nothing when no card was picked', () => {
    expect(buildCardRowMdx([], 'medium')).toBe('');
  });

  it('keeps a double quote in a card name from ending the attribute', () => {
    const out = buildCardRowMdx([{ printingId: 'abc', name: 'The "Big" One' }], 'medium');
    expect(out).toContain('name="The &quot;Big&quot; One"');
  });

  it('compiles under the article MDX options and hands each card its id and name', async () => {
    const seen: Array<{ printingId?: string; name?: string }> = [];
    const components = {
      CardRow: ({ size, children }: { size?: string; children?: ReactNode }) =>
        createElement('div', { 'data-size': size }, children),
      CardImage: (props: { printingId?: string; name?: string }) => {
        seen.push({ printingId: props.printingId, name: props.name });
        return createElement('i');
      },
    };
    const source = `Before.\n\n${buildCardRowMdx(
      [...cards, { printingId: 'abc', name: 'The "Big" One' }],
      'large',
    )}\n\nAfter.`;

    const { content } = await compileMDX({ source, options: ARTICLE_MDX_OPTIONS, components });
    const html = renderToStaticMarkup(content);

    expect(html).toContain('data-size="large"');
    expect(seen).toEqual([
      { printingId: 'GgpRCFRQJWGhfJNKMJGqH', name: "Maxx 'The Hype' Nitro" },
      { printingId: '6wwnFzmbdnkKmHMwqGCCJ', name: 'Hyper Driver' },
      { printingId: 'abc', name: 'The "Big" One' },
    ]);
  });
});
