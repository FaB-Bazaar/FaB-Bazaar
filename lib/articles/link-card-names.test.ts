/**
 * "Link the cards" without AI: find real card names in the writer's text and
 * wrap them in <InlineCard>, in place. Pure — the card list and the printing
 * ids are handed in.
 */
import { describe, it, expect } from 'vitest';
import { buildCardNameIndex, findCardNames, applyCardLinks, cardLinkKey } from './link-card-names';

const index = buildCardNameIndex(
  [
    { name: 'Command and Conquer', pitches: [1] },
    { name: 'Pummel', pitches: [1, 2, 3] },
    { name: 'Sink Below', pitches: [1, 2, 3] },
    { name: 'Sink', pitches: [null] },
    { name: "Nature's Path Pilgrimage", pitches: [1, 2, 3] },
    { name: 'Might', pitches: [null] },
    { name: 'Kano', pitches: [null] },
    { name: 'Kano, Dracai of Aether', pitches: [null] },
    { name: 'Banger!', pitches: [null] },
    { name: 'Superstar', pitches: [1] },
    { name: 'Hyper-X3', pitches: [null] },
    { name: 'Sprocket Rocket', pitches: [1, 2, 3] },
    { name: 'Everbloom // Life', pitches: [3] },
    { name: 'Life', pitches: [null] },
  ],
  { exclude: ['kano', 'kano, dracai of aether', 'pleiades, superstar'] },
);

const found = (text: string) => findCardNames(text, index).map((m) => ({ words: text.slice(m.start, m.end), card: m.card, pitch: m.pitch }));

describe('findCardNames', () => {
  it('finds a multi-word name however it is capitalised', () => {
    expect(found('I kept command and conquer and a Sink Below.')).toEqual([
      { words: 'command and conquer', card: 'Command and Conquer', pitch: undefined },
      { words: 'Sink Below', card: 'Sink Below', pitch: undefined },
    ]);
  });

  it('prefers the longest name at a spot', () => {
    expect(found('Sink Below it').map((m) => m.card)).toEqual(['Sink Below']);
  });

  it('takes a one-word name only when it is capitalised mid-sentence', () => {
    expect(found('I had Pummel ready.').map((m) => m.card)).toEqual(['Pummel']);
    expect(found('I would pummel him.')).toEqual([]);
    expect(found('Might be worth it. Might is fine.\nMight again')).toEqual([]);
    expect(found('He made a Might token.').map((m) => m.card)).toEqual(['Might']);
  });

  it('reads a colour next to the name as the pitch, and includes it in the link', () => {
    expect(found('a red Pummel and Sink Below (blue) and yellow sink below')).toEqual([
      { words: 'red Pummel', card: 'Pummel', pitch: 1 },
      { words: 'Sink Below (blue)', card: 'Sink Below', pitch: 3 },
      { words: 'yellow sink below', card: 'Sink Below', pitch: 2 },
    ]);
  });

  it('ignores a colour the card is not printed in', () => {
    expect(found('a blue Command and Conquer')).toEqual([
      { words: 'Command and Conquer', card: 'Command and Conquer', pitch: undefined },
    ]);
  });

  it('matches through apostrophe styles and leaves end punctuation out', () => {
    expect(found('Natures Path Pilgrimage, then nature’s path pilgrimage. What a Banger!').map((m) => m.words)).toEqual([
      'Natures Path Pilgrimage',
      'nature’s path pilgrimage',
      'Banger',
    ]);
  });

  it('does not match inside a longer word or across a sentence break', () => {
    expect(found('Pummeled and command and. Conquer and sinks below')).toEqual([]);
  });

  it('skips excluded names (heroes)', () => {
    expect(found('Beat Kano, then Kano, Dracai of Aether.')).toEqual([]);
  });

  it('takes a plural, and links the whole word', () => {
    expect(found('Two Sprocket Rockets and some Pummels.').map((m) => m.words)).toEqual(['Sprocket Rockets', 'Pummels']);
  });

  it('finds a double-faced name written with its slashes', () => {
    expect(found('I played Everbloom // Life early.')).toEqual([
      { words: 'Everbloom // Life', card: 'Everbloom // Life', pitch: undefined },
    ]);
  });

  it('takes a one-word name at a sentence start when it cannot be an ordinary word, or is in bold', () => {
    expect(found('Hyper-X3 banks them. **Pummel** is the best card.').map((m) => m.card)).toEqual(['Hyper-X3', 'Pummel']);
  });

  it('does not link a word that is part of a hero\'s name', () => {
    expect(found('Like Pleiades, Superstar could do. A real Superstar though.').map((m) => m.words)).toEqual(['Superstar']);
  });

  it('skips cards already linked, other tags, links and code', () => {
    const text = '<InlineCard printingId="old">Sink Below</InlineCard> [Sink Below](https://x.test) `Sink Below` <CardImage printingId="Pummel" /> Sink Below';

    expect(findCardNames(text, index)).toEqual([
      { start: text.length - 'Sink Below'.length, end: text.length, card: 'Sink Below', pitch: undefined, severalPitches: true },
    ]);
  });
});

describe('applyCardLinks', () => {
  const printings = new Map([
    [cardLinkKey('Pummel', 1), 'pummel-red'],
    [cardLinkKey('Sink Below', undefined), 'sink-red'],
  ]);

  it('wraps each match in place, keeping the writer\'s words', () => {
    const text = 'A red Pummel, then sink below.';

    expect(applyCardLinks(text, findCardNames(text, index), printings)).toEqual({
      text: 'A <InlineCard printingId="pummel-red">red Pummel</InlineCard>, then <InlineCard printingId="sink-red">sink below</InlineCard>.',
      count: 2,
    });
  });

  it('says the colour it picked when the card comes in several and the writer named none', () => {
    const text = 'sink below, a red Pummel and Command and Conquer';
    const picked = new Map([
      [cardLinkKey('Sink Below', undefined), { printingId: 'sink-red', pitch: 1 }],
      [cardLinkKey('Pummel', 1), { printingId: 'pummel-red', pitch: 1 }],
      [cardLinkKey('Command and Conquer', undefined), { printingId: 'cnc', pitch: 1 }],
    ]);

    expect(applyCardLinks(text, findCardNames(text, index), picked).text).toBe(
      '<InlineCard printingId="sink-red">sink below (red)</InlineCard>, a <InlineCard printingId="pummel-red">red Pummel</InlineCard> and <InlineCard printingId="cnc">Command and Conquer</InlineCard>',
    );
  });

  it('leaves a match with no printing, or an unsafe id, as plain text', () => {
    const text = 'Command and Conquer and Sink Below';
    const unsafe = new Map([[cardLinkKey('Sink Below', undefined), 'x"><script>']]);

    expect(applyCardLinks(text, findCardNames(text, index), unsafe)).toEqual({ text, count: 0 });
  });

  it('running it twice changes nothing the second time', () => {
    const once = applyCardLinks('Sink Below wins', findCardNames('Sink Below wins', index), printings);

    expect(findCardNames(once.text, index)).toEqual([]);
  });
});
