/**
 * "Have Volzar link the cards" — the pure half: reading the model's reply and
 * wrapping the writer's own words in <InlineCard> tags. The model never
 * rewrites the prose; it only points at words already in it.
 */
import { describe, it, expect } from 'vitest';
import { parseCardMentions, applyCardTags, buildTagCardsSystemPrompt } from './tag-cards';

describe('parseCardMentions', () => {
  const texts = ['I opened on CnC and then a red Pummel.', 'Sink Below saved me.'];

  it('reads mentions, mapping a pitch colour to its number', () => {
    const reply = '{"cards":[{"mention":"CnC","card":"Command and Conquer"},{"mention":"red Pummel","card":"Pummel","pitch":"red"},{"mention":"Sink Below","card":"Sink Below","pitch":2}]}';

    expect(parseCardMentions(reply, texts)).toEqual([
      { mention: 'CnC', card: 'Command and Conquer' },
      { mention: 'red Pummel', card: 'Pummel', pitch: 1 },
      { mention: 'Sink Below', card: 'Sink Below', pitch: 2 },
    ]);
  });

  it('reads a reply wrapped in a code fence', () => {
    const reply = '```json\n{"cards":[{"mention":"CnC","card":"Command and Conquer"}]}\n```';

    expect(parseCardMentions(reply, texts)).toHaveLength(1);
  });

  it('drops a mention that is not word-for-word in the text', () => {
    const reply = '{"cards":[{"mention":"Command and Conquer","card":"Command and Conquer"},{"mention":"cnc","card":"Command and Conquer"}]}';

    expect(parseCardMentions(reply, texts)).toEqual([]);
  });

  it('drops malformed entries, markup in a mention, and repeats', () => {
    const withMarkup = ['a <b>Pummel</b> and Pummel'];
    const reply = '{"cards":[{"mention":"<b>Pummel</b>","card":"Pummel"},{"mention":"Pummel","card":"Pummel"},{"mention":"Pummel","card":"Pummel"},{"mention":"a","card":"x"},{"mention":5},null]}';

    expect(parseCardMentions(reply, withMarkup)).toEqual([{ mention: 'Pummel', card: 'Pummel' }]);
  });

  it('returns nothing for a reply that is not the expected JSON', () => {
    expect(parseCardMentions('Sure! Here are the cards.', texts)).toEqual([]);
    expect(parseCardMentions('{"cards":"CnC"}', texts)).toEqual([]);
  });
});

describe('applyCardTags', () => {
  it('wraps every occurrence, keeping the writer\'s own words', () => {
    const result = applyCardTags('CnC into CnC.', [{ mention: 'CnC', printingId: 'p-1' }]);

    expect(result.text).toBe('<InlineCard printingId="p-1">CnC</InlineCard> into <InlineCard printingId="p-1">CnC</InlineCard>.');
    expect(result.count).toBe(2);
  });

  it('only matches whole words', () => {
    const result = applyCardTags('Pummels and Pummel', [{ mention: 'Pummel', printingId: 'p-1' }]);

    expect(result.text).toBe('Pummels and <InlineCard printingId="p-1">Pummel</InlineCard>');
  });

  it('prefers the longer mention when two overlap', () => {
    const result = applyCardTags('a red Pummel', [
      { mention: 'Pummel', printingId: 'yellow' },
      { mention: 'red Pummel', printingId: 'red' },
    ]);

    expect(result.text).toBe('a <InlineCard printingId="red">red Pummel</InlineCard>');
  });

  it('leaves cards that are already linked, other tags, links and code alone', () => {
    const text = '<InlineCard printingId="old">Pummel</InlineCard> [Pummel](https://x.test/Pummel) `Pummel` <CardImage printingId="Pummel" /> Pummel';

    const result = applyCardTags(text, [{ mention: 'Pummel', printingId: 'p-1' }]);

    expect(result.count).toBe(1);
    expect(result.text).toBe(text.replace(/ Pummel$/, ' <InlineCard printingId="p-1">Pummel</InlineCard>'));
  });

  it('running it twice changes nothing the second time', () => {
    const tags = [{ mention: 'Pummel', printingId: 'p-1' }];
    const once = applyCardTags('Pummel wins', tags);

    expect(applyCardTags(once.text, tags)).toEqual({ text: once.text, count: 0 });
  });

  it('ignores a printing id that could break out of the attribute', () => {
    const result = applyCardTags('Pummel', [{ mention: 'Pummel', printingId: 'x"><script>' }]);

    expect(result).toEqual({ text: 'Pummel', count: 0 });
  });

  it('handles mentions with punctuation', () => {
    const result = applyCardTags("Then Art of War (red).", [{ mention: 'Art of War (red)', printingId: 'p-1' }]);

    expect(result.text).toBe('Then <InlineCard printingId="p-1">Art of War (red)</InlineCard>.');
  });
});

describe('buildTagCardsSystemPrompt', () => {
  it('asks for JSON only and for the exact words', () => {
    const prompt = buildTagCardsSystemPrompt();

    expect(prompt).toContain('"cards"');
    expect(prompt).toMatch(/exactly as/i);
  });
});
