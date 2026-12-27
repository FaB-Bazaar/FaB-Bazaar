// The "My Results" matchup matrix: win rate against every opposing hero, one
// row per hero played or one row per deck. Pure — the service supplies the
// tallies, the page picks grouping/format/sort without another request.

export type FormatGroup = 'cc' | 'silver_age' | 'blitz' | 'living_legend' | 'commoner' | 'other';

export const FORMAT_GROUP_LABELS: Record<FormatGroup, string> = {
  cc: 'Classic Constructed',
  silver_age: 'Silver Age',
  blitz: 'Blitz',
  living_legend: 'Living Legend',
  commoner: 'Commoner',
  other: 'Other',
};

// Talishar format codes (see lib/talishar/canonicalHero.ts) → the format a
// player thinks in: casual, competitive and "future" queues are one format.
const FORMAT_GROUP_BY_CODE: Record<string, FormatGroup> = {
  '0': 'cc', '1': 'cc', '4': 'cc',
  '2': 'blitz', '3': 'blitz',
  '5': 'commoner',
  '8': 'living_legend', '9': 'living_legend', '11': 'living_legend', '13': 'living_legend',
  '14': 'silver_age', '15': 'silver_age', '16': 'silver_age',
};

export function formatGroupOf(code: string | number | null | undefined): FormatGroup {
  if (code == null) return 'other';
  return FORMAT_GROUP_BY_CODE[String(code)] ?? 'other';
}

/** Games one deck played as one hero against one opposing hero in one format. */
export interface MatchupTally {
  deckPublicId: string;
  deckName: string;
  playerHero: string;
  format: FormatGroup;
  opponentHero: string;
  games: number;
  wins: number;
}

export interface WinLoss { games: number; wins: number }

export interface MatrixRow {
  /** Hero id (by hero) or deck public id (by deck). */
  key: string;
  hero: string;
  deckPublicId: string | null;
  deckName: string | null;
  total: WinLoss;
  cells: Record<string, WinLoss>;
}

export interface MatrixColumn extends WinLoss { opponentHero: string }

export interface MatchupMatrix {
  rows: MatrixRow[];
  columns: MatrixColumn[];
  total: WinLoss;
  formats: { format: FormatGroup; games: number }[];
}

export function winRatePct(wins: number, games: number): number | null {
  return games > 0 ? Math.round((wins / games) * 100) : null;
}

export function buildMatchupMatrix(
  tallies: MatchupTally[],
  options: { groupBy: 'hero' | 'deck'; format: FormatGroup | 'all' },
): MatchupMatrix {
  const byFormat = new Map<FormatGroup, number>();
  for (const t of tallies) byFormat.set(t.format, (byFormat.get(t.format) ?? 0) + t.games);
  const formats = [...byFormat.entries()]
    .map(([format, games]) => ({ format, games }))
    .sort((a, b) => b.games - a.games);

  const rows = new Map<string, MatrixRow>();
  const columns = new Map<string, MatrixColumn>();
  const total: WinLoss = { games: 0, wins: 0 };
  const add = (to: WinLoss, t: MatchupTally) => { to.games += t.games; to.wins += t.wins; };

  for (const t of tallies) {
    if (options.format !== 'all' && t.format !== options.format) continue;
    const byDeck = options.groupBy === 'deck';
    const key = byDeck ? t.deckPublicId : t.playerHero;

    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        hero: t.playerHero,
        deckPublicId: byDeck ? t.deckPublicId : null,
        deckName: byDeck ? t.deckName : null,
        total: { games: 0, wins: 0 },
        cells: {},
      };
      rows.set(key, row);
    }
    add(row.total, t);
    add((row.cells[t.opponentHero] ??= { games: 0, wins: 0 }), t);

    let column = columns.get(t.opponentHero);
    if (!column) {
      column = { opponentHero: t.opponentHero, games: 0, wins: 0 };
      columns.set(t.opponentHero, column);
    }
    add(column, t);
    add(total, t);
  }

  return {
    rows: [...rows.values()].sort((a, b) => b.total.games - a.total.games),
    columns: [...columns.values()].sort((a, b) => b.games - a.games),
    total,
    formats,
  };
}

/** A hero's class(es) and talent(s), lowercase, as the hero roster has them. */
export interface HeroTraits { classes?: string[]; talents?: string[] }

export interface OpponentFilter { heroClass: string | null; talent: string | null }

/** The classes and talents found among the opposing heroes, A to Z. */
export function opponentTraitOptions(
  tallies: MatchupTally[],
  traits: Record<string, HeroTraits | undefined>,
): { classes: string[]; talents: string[] } {
  const classes = new Set<string>();
  const talents = new Set<string>();
  for (const t of tallies) {
    for (const c of traits[t.opponentHero]?.classes ?? []) classes.add(c);
    for (const c of traits[t.opponentHero]?.talents ?? []) talents.add(c);
  }
  return { classes: [...classes].sort(), talents: [...talents].sort() };
}

/**
 * Only the games against opposing heroes of the picked class and talent (both,
 * when both are picked). Filtering the tallies — not the finished matrix —
 * means the totals and the sort follow the heroes left on screen.
 */
export function filterTalliesByOpponent(
  tallies: MatchupTally[],
  traits: Record<string, HeroTraits | undefined>,
  filter: OpponentFilter,
): MatchupTally[] {
  if (!filter.heroClass && !filter.talent) return tallies;
  return tallies.filter((t) => {
    const hero = traits[t.opponentHero];
    if (filter.heroClass && !hero?.classes?.includes(filter.heroClass)) return false;
    if (filter.talent && !hero?.talents?.includes(filter.talent)) return false;
    return true;
  });
}

/**
 * Rows ordered by win rate in one column ('total' or an opposing hero id).
 * Rows with no games there stay last whichever way the sort runs.
 */
export function sortMatrixRows(
  rows: MatrixRow[],
  column: string | null,
  direction: 'asc' | 'desc',
): MatrixRow[] {
  if (!column) return rows;
  const record = (row: MatrixRow) => (column === 'total' ? row.total : row.cells[column]);
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const ra = record(a);
    const rb = record(b);
    if (!ra?.games || !rb?.games) return (rb?.games ? 1 : 0) - (ra?.games ? 1 : 0);
    return sign * (ra.wins / ra.games - rb.wins / rb.games) || rb.games - ra.games;
  });
}

/**
 * Cell tint for a win rate: red below even, green above, stronger the further
 * from 50%. Inline rgba in the 10%–42% range (components/CLAUDE.md, heatmaps);
 * the percentage is always printed too, so colour is never the only cue.
 */
export function heatColor(pct: number): string {
  const distance = Math.min(Math.abs(pct - 50), 50) / 50;
  const alpha = (0.1 + distance * 0.32).toFixed(2);
  if (pct === 50) return `rgba(148, 163, 184, ${alpha})`;
  return pct < 50 ? `rgba(239, 68, 68, ${alpha})` : `rgba(34, 197, 94, ${alpha})`;
}

/** A band of win rates, in the whole percentages the page prints. */
export interface MatchupTier {
  id: 'strong' | 'good' | 'even' | 'tough' | 'bad';
  label: string;
  range: string;
  minPct: number;
  maxPct: number;
}

/** Best first. Every percentage 0–100 is in exactly one tier. */
export const MATCHUP_TIERS: MatchupTier[] = [
  { id: 'strong', label: 'Strong', range: '70% and up', minPct: 70, maxPct: 100 },
  { id: 'good', label: 'Good', range: '55–69%', minPct: 55, maxPct: 69 },
  { id: 'even', label: 'Even', range: '45–54%', minPct: 45, maxPct: 54 },
  { id: 'tough', label: 'Tough', range: '31–44%', minPct: 31, maxPct: 44 },
  { id: 'bad', label: 'Bad', range: '30% and under', minPct: 0, maxPct: 30 },
];

export interface TieredMatchup extends WinLoss { opponentHero: string; pct: number }

/**
 * One row's opposing heroes sorted into win-rate tiers, best tier first; tiers
 * with no heroes are left out. A hero is filed by the rounded percentage the
 * page shows. Inside a tier: higher win rate first, then more games.
 */
export function tierMatchups(row: MatrixRow): { tier: MatchupTier; matchups: TieredMatchup[] }[] {
  const matchups: TieredMatchup[] = [];
  for (const [opponentHero, record] of Object.entries(row.cells)) {
    const pct = winRatePct(record.wins, record.games);
    if (pct !== null) matchups.push({ opponentHero, games: record.games, wins: record.wins, pct });
  }
  matchups.sort((a, b) => b.pct - a.pct || b.games - a.games || a.opponentHero.localeCompare(b.opponentHero));
  return MATCHUP_TIERS
    .map((tier) => ({ tier, matchups: matchups.filter((m) => m.pct >= tier.minPct && m.pct <= tier.maxPct) }))
    .filter((t) => t.matchups.length > 0);
}
