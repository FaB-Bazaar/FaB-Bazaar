/**
 * Unit tests for article creation templates (quick-write create page).
 *
 * A template = contentType + section skeleton. The writer's markdown from the
 * quick-write box is embedded as the template's text section.
 */

import { describe, it, expect } from 'vitest';
import { ARTICLE_TEMPLATES, buildTemplateArticle, runningRecords, resizeMatches } from './templates';
import { matchReportHeroNames } from './match-report-heroes';

describe('ARTICLE_TEMPLATES', () => {
  it('offers blank, tournament and hero-guide templates', () => {
    const keys = ARTICLE_TEMPLATES.map(t => t.key);
    expect(keys).toContain('blank');
    expect(keys).toContain('tournament');
    expect(keys).toContain('hero-guide');
  });

  it('every template has a label and description for the picker UI', () => {
    for (const t of ARTICLE_TEMPLATES) {
      expect(t.label).toBeTruthy();
      expect(t.description).toBeTruthy();
    }
  });
});

describe('buildTemplateArticle', () => {
  it('blank: just the markdown as a single text section, strategy type', () => {
    const result = buildTemplateArticle('blank', '## Hello\n\nWorld');

    expect(result.contentType).toBe('strategy');
    expect(result.sections).toEqual([{ type: 'text', content: '## Hello\n\nWorld' }]);
  });

  it('blank: empty markdown produces no sections', () => {
    const result = buildTemplateArticle('blank', '   ');

    expect(result.sections).toEqual([]);
  });

  it('tournament: intro → text → Deck Tech → rounds → Closing, with requested round count', () => {
    const result = buildTemplateArticle('tournament', 'How the day went', { rounds: 5 });

    expect(result.contentType).toBe('tournament');
    expect(result.sections.map(s => s.type)).toEqual([
      'intro',
      'event-info',
      'text',
      'section-header',
      'decklist-block',
      'section-header',
      'match-report',
      'match-report',
      'match-report',
      'match-report',
      'match-report',
      'section-header',
      'key-takeaways',
    ]);
    expect(result.sections[2]).toMatchObject({ type: 'text', content: 'How the day went' });

    const headers = result.sections.filter(s => s.type === 'section-header');
    expect(headers.map(h => h.title)).toEqual(['Deck Tech', 'Match Breakdown', 'Closing Thoughts']);
  });

  it('tournament: defaults to 6 rounds when no count given', () => {
    const result = buildTemplateArticle('tournament', '');

    expect(result.sections.filter(s => s.type === 'match-report')).toHaveLength(6);
  });

  it('tournament: clamps round count to a sane range', () => {
    const zero = buildTemplateArticle('tournament', '', { rounds: 0 });
    const huge = buildTemplateArticle('tournament', '', { rounds: 99 });
    const fractional = buildTemplateArticle('tournament', '', { rounds: 7.5 });

    expect(zero.sections.filter(s => s.type === 'match-report')).toHaveLength(1);
    expect(huge.sections.filter(s => s.type === 'match-report')).toHaveLength(30);
    expect(fractional.sections.filter(s => s.type === 'match-report')).toHaveLength(7);
  });

  it('tournament: keeps the text slot even when markdown is empty', () => {
    const result = buildTemplateArticle('tournament', '');

    expect(result.sections.map(s => s.type)).toContain('text');
  });

  it('tournament: rounds filled in on the create page become ready match reports', () => {
    const result = buildTemplateArticle('tournament', 'Short writeup', {
      matches: [
        { hero: 'Kano, Dracai of Aether', result: 'W', notes: 'Blazed them turn 3.' },
        { hero: 'Bravo, Showstopper', result: 'L', notes: '' },
        { hero: 'Dash, Inventor Extraordinaire', result: 'D', notes: 'Went to time.' },
      ],
    });

    const reports = result.sections.filter(s => s.type === 'match-report');
    expect(reports).toHaveLength(3);
    expect(reports[0]).toEqual({
      type: 'match-report',
      round: 'Round 1',
      opponent: '',
      hero: 'Kano, Dracai of Aether',
      heroPrintingId: '',
      result: 'W',
      record: '1-0',
      summary: 'Blazed them turn 3.',
      sideboard: '',
      sideboardCards: [],
    });
    expect(reports.map(r => r.round)).toEqual(['Round 1', 'Round 2', 'Round 3']);
    expect(reports.map(r => r.record)).toEqual(['1-0', '1-1', '1-1-1']);
  });

  it('tournament: the matches list wins over the rounds number, and is capped at 30', () => {
    const two = buildTemplateArticle('tournament', '', { rounds: 9, matches: [{}, {}] });
    const many = buildTemplateArticle('tournament', '', { matches: Array.from({ length: 40 }, () => ({})) });

    expect(two.sections.filter(s => s.type === 'match-report')).toHaveLength(2);
    expect(many.sections.filter(s => s.type === 'match-report')).toHaveLength(30);
  });

  it('tournament: a round left blank is still numbered, and trims what was typed', () => {
    const result = buildTemplateArticle('tournament', '', {
      matches: [{ hero: '  Kano  ', result: 'W', notes: '  gg  ' }, {}],
    });

    const reports = result.sections.filter(s => s.type === 'match-report');
    expect(reports[0]).toMatchObject({ hero: 'Kano', summary: 'gg' });
    expect(reports[1]).toMatchObject({ round: 'Round 2', hero: '', result: '', record: '', summary: '' });
  });

  it('tournament: the event details filled in on the create page land in the event block', () => {
    const result = buildTemplateArticle('tournament', '', {
      event: { date: '2027-01-02', location: ' Atlanta, GA ', storeId: 'abc', storeName: 'Giga-Bites Cafe' },
    });

    expect(result.sections.find(s => s.type === 'event-info')).toEqual({
      type: 'event-info', date: '2027-01-02', location: 'Atlanta, GA', storeId: 'abc', storeName: 'Giga-Bites Cafe',
    });
  });

  it('tournament: the event block is there, blank, when nothing was filled in', () => {
    const result = buildTemplateArticle('tournament', '');

    expect(result.sections.find(s => s.type === 'event-info')).toEqual({
      type: 'event-info', date: '', location: '', storeId: '', storeName: '',
    });
  });

  it('tournament: a picked deck or a pasted link lands on the decklist block', () => {
    const deck = buildTemplateArticle('tournament', '', { decklist: { deckId: 'abc123' } });
    const link = buildTemplateArticle('tournament', '', { decklist: { exportUrl: 'https://fabrary.net/decks/01J' } });
    const none = buildTemplateArticle('tournament', '');

    expect(deck.sections.find(s => s.type === 'decklist-block')).toEqual({ type: 'decklist-block', deckId: 'abc123' });
    expect(link.sections.find(s => s.type === 'decklist-block')).toEqual({ type: 'decklist-block', exportUrl: 'https://fabrary.net/decks/01J' });
    expect(none.sections.find(s => s.type === 'decklist-block')).toEqual({ type: 'decklist-block' });
  });

  it('hero-guide: skeleton is intro → text → spotlight → carousel → takeaways, hero type', () => {
    const result = buildTemplateArticle('hero-guide', 'Why this hero rocks');

    expect(result.contentType).toBe('hero');
    expect(result.sections.map(s => s.type)).toEqual([
      'intro',
      'text',
      'spotlight-card',
      'card-carousel',
      'key-takeaways',
    ]);
  });

  it('card-carousel sections start with an empty cards array (editor contract)', () => {
    const result = buildTemplateArticle('hero-guide', 'x');

    const carousel = result.sections.find(s => s.type === 'card-carousel');
    expect(carousel).toMatchObject({ cards: [] });
  });

  it('unknown template falls back to blank', () => {
    const result = buildTemplateArticle('nope' as any, 'text');

    expect(result.contentType).toBe('strategy');
    expect(result.sections).toEqual([{ type: 'text', content: 'text' }]);
  });
});

describe('runningRecords', () => {
  it('counts wins-losses, adding draws only once there is one', () => {
    expect(runningRecords([{ result: 'W' }, { result: 'W' }, { result: 'L' }, { result: 'D' }]))
      .toEqual(['1-0', '2-0', '2-1', '2-1-1']);
  });

  it('stops at the first round without a result — a record with a gap would be wrong', () => {
    expect(runningRecords([{ result: 'W' }, {}, { result: 'W' }])).toEqual(['1-0', '', '']);
  });
});

describe('resizeMatches', () => {
  it('adds blank rounds and keeps what was already filled in', () => {
    const grown = resizeMatches([{ hero: 'Kano', result: 'W' }], 3);

    expect(grown).toHaveLength(3);
    expect(grown[0]).toEqual({ hero: 'Kano', result: 'W' });
  });

  it('drops rounds from the end and clamps to 1–30', () => {
    const three = [{ hero: 'a' }, { hero: 'b' }, { hero: 'c' }];

    expect(resizeMatches(three, 2)).toEqual([{ hero: 'a' }, { hero: 'b' }]);
    expect(resizeMatches(three, 0)).toHaveLength(1);
    expect(resizeMatches(three, 99)).toHaveLength(30);
    expect(resizeMatches(three, NaN)).toHaveLength(3);
  });
});

describe('matchReportHeroNames', () => {
  it('lists adult and young heroes once each, sorted', () => {
    const names = matchReportHeroNames();

    expect(names).toContain('Kano, Dracai of Aether');
    expect(names).toContain('Kano');
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);
  });
});
