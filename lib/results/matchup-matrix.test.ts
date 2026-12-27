/**
 * The "My Results" matchup matrix: a player's win rate against every opposing
 * hero, one row per hero they played or one row per deck.
 */
import { describe, it, expect } from 'vitest';
import {
  buildMatchupMatrix,
  filterTalliesByOpponent,
  opponentTraitOptions,
  formatGroupOf,
  heatColor,
  sortMatrixRows,
  tierMatchups,
  MATCHUP_TIERS,
  winRatePct,
  type MatchupTally,
} from './matchup-matrix';

const tally = (over: Partial<MatchupTally>): MatchupTally => ({
  deckPublicId: 'deck-a',
  deckName: 'Deck A',
  playerHero: 'dash_io',
  format: 'cc',
  opponentHero: 'kano',
  games: 1,
  wins: 0,
  ...over,
});

describe('formatGroupOf', () => {
  it('folds casual, competitive and future queues into one format', () => {
    expect(['0', '1', '4'].map(formatGroupOf)).toEqual(['cc', 'cc', 'cc']);
    expect(['14', '15', '16'].map(formatGroupOf)).toEqual(['silver_age', 'silver_age', 'silver_age']);
    expect(['2', '3'].map(formatGroupOf)).toEqual(['blitz', 'blitz']);
    expect(['8', '13'].map(formatGroupOf)).toEqual(['living_legend', 'living_legend']);
    expect(formatGroupOf('5')).toBe('commoner');
  });

  it('puts anything else, and a game with no format, under other', () => {
    expect(formatGroupOf('17')).toBe('other');
    expect(formatGroupOf(null)).toBe('other');
  });
});

describe('winRatePct', () => {
  it('rounds to a whole percent and is null with no games', () => {
    expect(winRatePct(2, 3)).toBe(67);
    expect(winRatePct(0, 4)).toBe(0);
    expect(winRatePct(0, 0)).toBeNull();
  });
});

describe('buildMatchupMatrix', () => {
  const tallies: MatchupTally[] = [
    // Two Dash decks: by hero they are one row, by deck they are two.
    tally({ deckPublicId: 'deck-a', deckName: 'Deck A', opponentHero: 'kano', games: 4, wins: 3 }),
    tally({ deckPublicId: 'deck-b', deckName: 'Deck B', opponentHero: 'kano', games: 2, wins: 0 }),
    tally({ deckPublicId: 'deck-b', deckName: 'Deck B', opponentHero: 'katsu', games: 10, wins: 5 }),
    tally({ deckPublicId: 'deck-c', deckName: 'Deck C', playerHero: 'bravo', opponentHero: 'kano', games: 1, wins: 1 }),
    // A Silver Age game — out of the picture when the format is CC.
    tally({ deckPublicId: 'deck-d', deckName: 'Deck D', playerHero: 'dash', format: 'silver_age', opponentHero: 'kano', games: 7, wins: 7 }),
  ];

  it('by hero: one row per hero played, decks combined', () => {
    const m = buildMatchupMatrix(tallies, { groupBy: 'hero', format: 'cc' });
    expect(m.rows.map((r) => r.key)).toEqual(['dash_io', 'bravo']);
    const dash = m.rows[0];
    expect(dash.total).toEqual({ games: 16, wins: 8 });
    expect(dash.cells.kano).toEqual({ games: 6, wins: 3 });
    expect(dash.cells.katsu).toEqual({ games: 10, wins: 5 });
    expect(dash.deckName).toBeNull();
  });

  it('by deck: one row per deck, naming the deck and its hero', () => {
    const m = buildMatchupMatrix(tallies, { groupBy: 'deck', format: 'cc' });
    expect(m.rows.map((r) => r.key)).toEqual(['deck-b', 'deck-a', 'deck-c']);
    expect(m.rows[1]).toMatchObject({
      hero: 'dash_io', deckPublicId: 'deck-a', deckName: 'Deck A',
      total: { games: 4, wins: 3 }, cells: { kano: { games: 4, wins: 3 } },
    });
  });

  it('lists opposing heroes most-played first, with their totals across rows', () => {
    const m = buildMatchupMatrix(tallies, { groupBy: 'hero', format: 'cc' });
    expect(m.columns).toEqual([
      { opponentHero: 'katsu', games: 10, wins: 5 },
      { opponentHero: 'kano', games: 7, wins: 4 },
    ]);
    expect(m.total).toEqual({ games: 17, wins: 9 });
  });

  it('a cell with no games is absent, not a zero', () => {
    const m = buildMatchupMatrix(tallies, { groupBy: 'hero', format: 'cc' });
    expect(m.rows.find((r) => r.key === 'bravo')!.cells.katsu).toBeUndefined();
  });

  it('format "all" takes every game', () => {
    const m = buildMatchupMatrix(tallies, { groupBy: 'hero', format: 'all' });
    expect(m.total).toEqual({ games: 24, wins: 16 });
    expect(m.rows.map((r) => r.key)).toEqual(['dash_io', 'dash', 'bravo']);
  });

  it('reports which formats have games, most-played first', () => {
    const m = buildMatchupMatrix(tallies, { groupBy: 'hero', format: 'cc' });
    expect(m.formats).toEqual([
      { format: 'cc', games: 17 },
      { format: 'silver_age', games: 7 },
    ]);
  });

  it('is empty, not broken, with no games', () => {
    const m = buildMatchupMatrix([], { groupBy: 'hero', format: 'all' });
    expect(m).toEqual({ rows: [], columns: [], total: { games: 0, wins: 0 }, formats: [] });
  });
});

describe('sortMatrixRows', () => {
  const m = buildMatchupMatrix(
    [
      tally({ playerHero: 'dash_io', opponentHero: 'kano', games: 10, wins: 2 }),
      tally({ playerHero: 'bravo', opponentHero: 'kano', games: 2, wins: 2 }),
      tally({ playerHero: 'bravo', opponentHero: 'katsu', games: 2, wins: 0 }),
      tally({ playerHero: 'oldhim', opponentHero: 'katsu', games: 1, wins: 1 }),
    ],
    { groupBy: 'hero', format: 'all' },
  );

  it('orders rows by win rate against one opposing hero', () => {
    expect(sortMatrixRows(m.rows, 'kano', 'desc').map((r) => r.key)).toEqual(['bravo', 'dash_io', 'oldhim']);
    expect(sortMatrixRows(m.rows, 'kano', 'asc').map((r) => r.key)).toEqual(['dash_io', 'bravo', 'oldhim']);
  });

  it('keeps rows with no games in that matchup last in both directions', () => {
    expect(sortMatrixRows(m.rows, 'katsu', 'desc').at(-1)!.key).toBe('dash_io');
    expect(sortMatrixRows(m.rows, 'katsu', 'asc').at(-1)!.key).toBe('dash_io');
  });

  it('orders rows by overall win rate', () => {
    expect(sortMatrixRows(m.rows, 'total', 'desc').map((r) => r.key)).toEqual(['oldhim', 'bravo', 'dash_io']);
  });

  it('with no sort column, keeps the most-played order', () => {
    expect(sortMatrixRows(m.rows, null, 'desc').map((r) => r.key)).toEqual(['dash_io', 'bravo', 'oldhim']);
  });
});

describe('heatColor', () => {
  it('is red below even, green above, neutral at even', () => {
    expect(heatColor(20)).toMatch(/^rgba\(239, 68, 68, /);
    expect(heatColor(80)).toMatch(/^rgba\(34, 197, 94, /);
    expect(heatColor(50)).toMatch(/^rgba\(148, 163, 184, /);
  });

  it('gets stronger the further from even, within the 10%–42% tint range', () => {
    const alpha = (c: string) => Number(c.match(/, ([\d.]+)\)$/)![1]);
    expect(alpha(heatColor(0))).toBeCloseTo(0.42);
    expect(alpha(heatColor(100))).toBeCloseTo(0.42);
    expect(alpha(heatColor(40))).toBeGreaterThan(alpha(heatColor(48)));
    expect(alpha(heatColor(48))).toBeGreaterThanOrEqual(0.1);
  });
});

describe('filtering opposing heroes by class and talent', () => {
  const traits = {
    kano: { classes: ['wizard'], talents: [] },
    nuu: { classes: ['assassin'], talents: ['mystic'] },
    zen: { classes: ['ninja'], talents: ['mystic'] },
    katsu: { classes: ['ninja'], talents: [] },
  };
  const tallies: MatchupTally[] = [
    tally({ opponentHero: 'kano', games: 4, wins: 3 }),
    tally({ opponentHero: 'nuu', games: 2, wins: 1 }),
    tally({ opponentHero: 'zen', games: 3, wins: 0 }),
    tally({ opponentHero: 'katsu', games: 1, wins: 1 }),
    tally({ opponentHero: 'mystery_hero', games: 1, wins: 0 }),
  ];
  const opponents = (list: MatchupTally[]) => list.map((t) => t.opponentHero);

  it('lists the classes and talents of the heroes you faced, A to Z', () => {
    expect(opponentTraitOptions(tallies, traits)).toEqual({
      classes: ['assassin', 'ninja', 'wizard'],
      talents: ['mystic'],
    });
  });

  it('keeps everything when no class or talent is picked', () => {
    expect(filterTalliesByOpponent(tallies, traits, { heroClass: null, talent: null })).toEqual(tallies);
  });

  it('keeps only opposing heroes of the picked class', () => {
    expect(opponents(filterTalliesByOpponent(tallies, traits, { heroClass: 'ninja', talent: null }))).toEqual(['zen', 'katsu']);
  });

  it('keeps only opposing heroes with the picked talent', () => {
    expect(opponents(filterTalliesByOpponent(tallies, traits, { heroClass: null, talent: 'mystic' }))).toEqual(['nuu', 'zen']);
  });

  it('needs both when a class and a talent are picked', () => {
    expect(opponents(filterTalliesByOpponent(tallies, traits, { heroClass: 'ninja', talent: 'mystic' }))).toEqual(['zen']);
  });

  it('totals then count only the heroes left', () => {
    const matrix = buildMatchupMatrix(
      filterTalliesByOpponent(tallies, traits, { heroClass: 'ninja', talent: null }),
      { groupBy: 'hero', format: 'all' },
    );
    expect(matrix.columns.map((c) => c.opponentHero)).toEqual(['zen', 'katsu']);
    expect(matrix.total).toEqual({ games: 4, wins: 1 });
  });
});

describe('tierMatchups', () => {
  const m = buildMatchupMatrix(
    [
      tally({ opponentHero: 'kano', games: 2, wins: 2 }),
      tally({ opponentHero: 'bravo', games: 1, wins: 1 }),
      tally({ opponentHero: 'oldhim', games: 4, wins: 3 }),
      tally({ opponentHero: 'katsu', games: 3, wins: 2 }),
      tally({ opponentHero: 'briar', games: 6, wins: 3 }),
      tally({ opponentHero: 'iyslander', games: 3, wins: 1 }),
      tally({ opponentHero: 'fai', games: 4, wins: 1 }),
      tally({ opponentHero: 'zen', games: 1, wins: 0 }),
    ],
    { groupBy: 'hero', format: 'all' },
  );
  const tiers = tierMatchups(m.rows[0]);

  it('puts each opposing hero in the tier its win rate falls in, best tier first', () => {
    expect(tiers.map((t) => [t.tier.id, t.matchups.map((x) => x.opponentHero)])).toEqual([
      ['strong', ['kano', 'bravo', 'oldhim']],
      ['good', ['katsu']],
      ['even', ['briar']],
      ['tough', ['iyslander']],
      ['bad', ['fai', 'zen']],
    ]);
  });

  it('orders a tier by win rate, then by games played', () => {
    // kano and bravo are both 100%; kano has more games. oldhim is 75%.
    expect(tiers[0].matchups.map((x) => x.pct)).toEqual([100, 100, 75]);
    expect(tiers[0].matchups.map((x) => x.games)).toEqual([2, 1, 4]);
  });

  it('leaves out tiers with no heroes', () => {
    const one = buildMatchupMatrix([tally({ opponentHero: 'kano', games: 2, wins: 1 })], { groupBy: 'hero', format: 'all' });
    expect(tierMatchups(one.rows[0]).map((t) => t.tier.id)).toEqual(['even']);
  });

  it('files a hero by the percentage shown, so the tier label never contradicts the number', () => {
    // 5 of 11 is 45.45% — shown as 45%, which the "even" tier (45–54%) covers.
    const edge = buildMatchupMatrix([tally({ opponentHero: 'kano', games: 11, wins: 5 })], { groupBy: 'hero', format: 'all' });
    expect(tierMatchups(edge.rows[0])[0].tier.id).toBe('even');
  });

  it('every percentage from 0 to 100 belongs to exactly one tier', () => {
    for (let pct = 0; pct <= 100; pct++) {
      expect(MATCHUP_TIERS.filter((t) => pct >= t.minPct && pct <= t.maxPct)).toHaveLength(1);
    }
  });
});
