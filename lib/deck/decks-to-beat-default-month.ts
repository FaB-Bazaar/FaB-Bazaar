// lib/deck/decks-to-beat-default-month.ts
// What the Decks to Beat page opens on when the URL has no ?date=.
//
// Rule: the RECENT window — the current calendar month and the two before it —
// unless that whole window has no featured decks in ANY format; only then
// revert to the single latest month that does. `latest` must be the
// cross-format latest featured month (deckService.getLatestFeaturedMonth()
// with no format), NOT the active tab's: a format tab that hasn't been
// populated yet is not a reason to leave the window.
//
// One month alone went empty at the start of every month, before that month's
// events were added; three keeps the page current without opening on nothing.

export interface YearMonth {
  year: number;
  month: number; // 1-12
}

/** How many months the default view covers, the current one included. */
export const DECKS_TO_BEAT_RECENT_MONTHS = 3;

export type DecksToBeatDefault = { mode: 'recent' } | ({ mode: 'month' } & YearMonth);

const monthIndex = (ym: YearMonth) => ym.year * 12 + (ym.month - 1);
const fromMonthIndex = (index: number): YearMonth => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });
const firstDay = (ym: YearMonth) => `${ym.year}-${String(ym.month).padStart(2, '0')}-01`;

/**
 * The `months` calendar months ending with `end`, as an event_date range:
 * `dateFrom` inclusive, `dateTo` exclusive (the first day of the month after).
 */
export function monthWindow(end: YearMonth, months: number): { start: YearMonth; dateFrom: string; dateTo: string } {
  const endIndex = monthIndex(end);
  const start = fromMonthIndex(endIndex - (Math.max(1, months) - 1));
  return { start, dateFrom: firstDay(start), dateTo: firstDay(fromMonthIndex(endIndex + 1)) };
}

export function resolveDecksToBeatDefault(
  latest: YearMonth | null | undefined,
  now: YearMonth
): DecksToBeatDefault {
  if (!latest) return { mode: 'recent' };
  // Inside the window → it has decks. Later than now → future-dated data
  // oddity, never jump forward. Only a month before the window reverts.
  const oldestInWindow = monthIndex(now) - (DECKS_TO_BEAT_RECENT_MONTHS - 1);
  return monthIndex(latest) < oldestInWindow ? { mode: 'month', ...latest } : { mode: 'recent' };
}
