// Article creation templates for the quick-write create page.
//
// A template = contentType + section skeleton. The writer's markdown from the
// quick-write box is embedded as the skeleton's text section; the rest are
// empty blocks the editor's section components fill in (same shapes the
// "Add Section" dropdown creates — bare { type } except where an editor
// expects a field to exist, e.g. card-carousel's cards array).

import { cleanEventInfo, type EventInfo } from './event-info';

export type ArticleTemplateKey = 'blank' | 'tournament' | 'hero-guide';

export type MatchResult = 'W' | 'L' | 'D';

// One round as filled in on the create page. Everything is optional: a round
// left blank still gets its (numbered) match report to fill in later.
export interface TemplateMatch {
  hero?: string; // opponent's hero
  result?: MatchResult | '';
  notes?: string;
}

export interface ArticleTemplateOptions {
  rounds?: number; // tournament only — event sizes vary
  matches?: TemplateMatch[]; // tournament only — when given, one report per entry (wins over `rounds`)
  event?: Partial<EventInfo>; // tournament only — date, location, store
  decklist?: { deckId?: string; exportUrl?: string }; // tournament only — a FaB Bazaar deck, or a link to a list elsewhere
}

export interface ArticleTemplate {
  key: ArticleTemplateKey;
  label: string;
  description: string;
  contentType: 'strategy' | 'tournament' | 'hero';
  buildSections: (content: string, options?: ArticleTemplateOptions) => any[];
}

export const DEFAULT_ROUNDS = 6;
const MIN_ROUNDS = 1;
const MAX_ROUNDS = 30;

function clampRounds(n: number): number {
  return Math.min(MAX_ROUNDS, Math.max(MIN_ROUNDS, Math.floor(n)));
}

// The record after each round ("2-1", "2-1-1" once there is a draw). Blank
// from the first round without a result on — a record with a gap is wrong.
export function runningRecords(matches: TemplateMatch[]): string[] {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let complete = true;
  return matches.map((m) => {
    if (m.result === 'W') wins++;
    else if (m.result === 'L') losses++;
    else if (m.result === 'D') draws++;
    else complete = false;
    if (!complete) return '';
    return draws > 0 ? `${wins}-${losses}-${draws}` : `${wins}-${losses}`;
  });
}

// Grow or shrink the round list to `count` (1–30), keeping what is filled in.
export function resizeMatches(matches: TemplateMatch[], count: number): TemplateMatch[] {
  if (!Number.isFinite(count)) return matches;
  const target = clampRounds(count);
  if (target <= matches.length) return matches.slice(0, target);
  return [...matches, ...Array.from({ length: target - matches.length }, () => ({}))];
}

// Same field set the editor's "Add Section → Match Report" creates.
function matchReportSections(matches: TemplateMatch[]): any[] {
  const records = runningRecords(matches);
  return matches.map((m, i) => ({
    type: 'match-report',
    round: `Round ${i + 1}`,
    opponent: '',
    hero: (m.hero ?? '').trim(),
    heroPrintingId: '',
    result: m.result ?? '',
    record: records[i],
    summary: (m.notes ?? '').trim(),
    sideboard: '',
    sideboardCards: [],
  }));
}

export const ARTICLE_TEMPLATES: ArticleTemplate[] = [
  {
    key: 'blank',
    label: 'Just Write',
    description: 'A blank page. Add cards, decklists and more later in the editor.',
    contentType: 'strategy',
    buildSections: (content) => (content.trim() ? [{ type: 'text', content }] : []),
  },
  {
    key: 'tournament',
    label: 'Tournament Report',
    description: 'Decklist, round-by-round match reports and key takeaways, ready to fill in.',
    contentType: 'tournament',
    buildSections: (content, options) => {
      const reports = options?.matches
        ? matchReportSections(options.matches.slice(0, MAX_ROUNDS))
        : Array.from({ length: clampRounds(options?.rounds ?? DEFAULT_ROUNDS) }, () => ({ type: 'match-report' }));
      return [
        { type: 'intro' },
        { type: 'event-info', ...cleanEventInfo(options?.event) },
        { type: 'text', content },
        { type: 'section-header', title: 'Deck Tech', level: '2' },
        {
          type: 'decklist-block',
          ...(options?.decklist?.deckId ? { deckId: options.decklist.deckId } : {}),
          ...(options?.decklist?.exportUrl ? { exportUrl: options.decklist.exportUrl } : {}),
        },
        { type: 'section-header', title: 'Match Breakdown', level: '2' },
        ...reports,
        { type: 'section-header', title: 'Closing Thoughts', level: '2' },
        { type: 'key-takeaways' },
      ];
    },
  },
  {
    key: 'hero-guide',
    label: 'Hero Guide',
    description: 'Spotlight card, card carousel and key takeaways for a hero deep-dive.',
    contentType: 'hero',
    buildSections: (content) => [
      { type: 'intro' },
      { type: 'text', content },
      { type: 'spotlight-card' },
      { type: 'card-carousel', cards: [] },
      { type: 'key-takeaways' },
    ],
  },
];

export function buildTemplateArticle(
  key: ArticleTemplateKey,
  content: string,
  options?: ArticleTemplateOptions
): { contentType: ArticleTemplate['contentType']; sections: any[] } {
  const template = ARTICLE_TEMPLATES.find((t) => t.key === key) ?? ARTICLE_TEMPLATES[0];
  return {
    contentType: template.contentType,
    sections: template.buildSections(content, options),
  };
}
