/**
 * The writer's view of a text with card links: plain words, no tags or ids.
 * The stored text keeps its <InlineCard> tags; these functions go between the
 * two and carry the links through an edit.
 */
import { describe, it, expect } from 'vitest';
import { toDisplayText, fromDisplayText } from './card-link-text';

const zip = (id: string, words = 'zipper hit') => `<InlineCard printingId="${id}">${words}</InlineCard>`;
const stored = `I attacked with ${zip('red')} and he used ${zip('sink', 'sink below')}, then ${zip('blue')} again.`;
const shown = 'I attacked with zipper hit and he used sink below, then zipper hit again.';

describe('toDisplayText', () => {
  it('shows only the words', () => {
    expect(toDisplayText(stored)).toBe(shown);
    expect(toDisplayText('no links here')).toBe('no links here');
  });

  it('leaves other tags as written', () => {
    expect(toDisplayText(`<CardImage printingId="x" /> and ${zip('red')}`)).toBe('<CardImage printingId="x" /> and zipper hit');
  });
});

describe('fromDisplayText', () => {
  it('gives back the stored text when nothing was typed', () => {
    expect(fromDisplayText(shown, stored)).toBe(stored);
  });

  it('keeps every link when typing before, between or after them', () => {
    expect(fromDisplayText(`So ${shown}`, stored)).toBe(`So ${stored}`);
    expect(fromDisplayText(shown.replace('and he used', 'and then he used'), stored)).toBe(stored.replace('and he used', 'and then he used'));
    expect(fromDisplayText(`${shown} GG.`, stored)).toBe(`${stored} GG.`);
  });

  it('keeps each of two links on the same words pointing at its own printing', () => {
    const edited = fromDisplayText(shown.replace('he used', 'he blocked with'), stored);

    expect(edited).toContain(`attacked with ${zip('red')}`);
    expect(edited).toContain(`then ${zip('blue')} again`);
  });

  it('keeps a link when typing right after or right before its words', () => {
    expect(fromDisplayText('zipper hits', zip('red'))).toBe(`${zip('red')}s`);
    expect(fromDisplayText('a zipper hit', zip('red'))).toBe(`a ${zip('red')}`);
  });

  it('drops a link whose words were changed, keeping the others', () => {
    const edited = fromDisplayText(shown.replace('sink below', 'sink belw'), stored);

    expect(edited).toBe(`I attacked with ${zip('red')} and he used sink belw, then ${zip('blue')} again.`);
  });

  it('drops the links inside a deleted stretch', () => {
    expect(fromDisplayText('I attacked with zipper hit again.', stored)).toBe(`I attacked with ${zip('red')} again.`);
    expect(fromDisplayText('', stored)).toBe('');
  });

  it('keeps a tag that was typed or inserted into the box', () => {
    const edited = fromDisplayText(`${shown} ${zip('new', 'Pummel')}`, stored);

    expect(edited).toBe(`${stored} ${zip('new', 'Pummel')}`);
    expect(toDisplayText(edited)).toBe(`${shown} Pummel`);
  });
});
