import { describe, it, expect } from 'vitest';
import React from 'react';
import { compileMDX } from 'next-mdx-remote/rsc';
import { renderToStaticMarkup } from 'react-dom/server';
import { ARTICLE_MDX_OPTIONS } from '@/lib/articles/mdx-options';
import { buildCardRowMdx, CARD_ROW_SIZES } from '@/lib/articles/card-row';
import CardRow from './CardRow';
import CardImageView from './CardImageView';

// The article page's CardImage looks the printing up in the database; here the
// lookup is replaced so the real row + image markup can be rendered.
const CardImage = (props: { printingId: string; name?: string; size?: string }) => (
  <CardImageView {...props} imageUrl={props.printingId === 'no-image' ? null : `https://img.test/${props.printingId}`} />
);

const render = async (source: string) =>
  renderToStaticMarkup(
    (await compileMDX({ source, options: ARTICLE_MDX_OPTIONS, components: { CardRow, CardImage } })).content,
  );

describe('<CardRow> with <CardImage> in an article text block', () => {
  it('renders what the editor inserts as linked images at the row size', async () => {
    const html = await render(
      buildCardRowMdx([{ printingId: 'abc', name: "Maxx 'The Hype' Nitro" }], 'small'),
    );
    expect(html).toContain(`style="--card-image-width:${CARD_ROW_SIZES.small}px"`);
    expect(html).toContain('href="/printing/abc"');
    expect(html).toContain('src="https://img.test/abc"');
    expect(html).toContain('alt="Maxx &#x27;The Hype&#x27; Nitro"');
  });

  it("lets one image set its own size", async () => {
    const html = await render('<CardRow>\n<CardImage printingId="abc" size="large" />\n</CardRow>');
    expect(html).toContain(`style="width:${CARD_ROW_SIZES.large}px"`);
  });

  it('shows the card name in place of a missing image', async () => {
    const html = await render('<CardRow size="medium">\n<CardImage printingId="no-image" name="Vigor" />\n</CardRow>');
    expect(html).not.toContain('<img');
    expect(html).toContain('>Vigor</span>');
  });

  it('leaves a row without a size as it was', async () => {
    const html = await render('<CardRow>\n\nhello\n\n</CardRow>');
    expect(html).not.toContain('--card-image-width');
    expect(html).not.toContain('not-prose');
  });
});
