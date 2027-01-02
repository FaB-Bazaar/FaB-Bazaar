// Tier lists: a player's named ranking of heroes ("Road to Nationals 2027 A"),
// made by hand or read off someone's picture, that the My Results page sets
// their own record against. Pure — no DB, safe to import in the browser.
import { HERO_INFO, YOUNG_HERO_INFO, HERO_NICKNAMES, TALISHAR_HERO_SLUGS } from '@/lib/fab-constants/heroes';
import { toTalisharIdentifier } from '@/lib/utils';
import { describeHero } from '@/lib/results/hero-display';
import { winRatePct, type FormatGroup, type WinLoss } from '@/lib/results/matchup-matrix';

/** Row colours, in the order a new list hands them out (top tier first). */
export const TIER_COLORS = ['red', 'orange', 'yellow', 'green', 'purple', 'blue', 'gray'] as const;
export type TierColor = (typeof TIER_COLORS)[number];

export type TierListFormat = Exclude<FormatGroup, 'other'>;
export const TIER_LIST_FORMATS: TierListFormat[] = ['cc', 'silver_age', 'blitz', 'living_legend', 'commoner'];
// Formats played with young heroes; the rest use the adult cards.
const YOUNG_FORMATS = new Set<TierListFormat>(['silver_age', 'blitz', 'commoner']);

export const TIER_LIST_NAME_MAX = 80;
export const TIER_LABEL_MAX = 40;
export const MAX_TIERS = 12;

/** One row of a list. Heroes are Talishar hero ids, in the order shown. */
export interface Tier { label: string; color: TierColor; heroes: string[] }

export interface TierListContent { name: string; format: TierListFormat; tiers: Tier[] }

interface RosterHero { id: string; key: string; shortName: string; nameWords: string[] }

const rosters = new Map<boolean, RosterHero[]>();

function rosterFor(format: TierListFormat): RosterHero[] {
  const young = YOUNG_FORMATS.has(format);
  let roster = rosters.get(young);
  if (!roster) {
    roster = Object.entries(young ? YOUNG_HERO_INFO : HERO_INFO).map(([key, info]) => ({
      id: TALISHAR_HERO_SLUGS[key] ?? toTalisharIdentifier(key),
      key,
      shortName: info.shortName,
      // The name before the title: "ser boltyn, breaker of dawn" → [boltyn].
      nameWords: toTalisharIdentifier(key.split(',')[0]).split('_').filter((w) => w !== 'ser'),
    }));
    rosters.set(young, roster);
  }
  return roster;
}

/** Every hero a list of this format can hold, as Talishar ids. */
export function tierListHeroIds(format: TierListFormat): string[] {
  return rosterFor(format).map((h) => h.id);
}

export type HeroResolution = { id: string } | { error: 'unknown' } | { error: 'ambiguous'; candidates: string[] };

/**
 * A hero as someone would write it → the Talishar id of that hero in this
 * format (adult card for Classic Constructed, young for Blitz / Silver Age).
 * A first name shared by several heroes (Arakni, Bravo, Dash) is never
 * guessed: the answer lists the heroes it could mean.
 */
export function resolveTierListHero(input: string, format: TierListFormat): HeroResolution {
  const q = toTalisharIdentifier(String(input ?? '').trim());
  if (!q) return { error: 'unknown' };
  const roster = rosterFor(format);

  const exact = roster.find((h) => h.id === q || toTalisharIdentifier(h.key) === q);
  if (exact) return { id: exact.id };

  // "Ser Boltyn" and "Boltyn" are the same name.
  const qWords = q.split('_').filter((w) => w !== 'ser');
  const qName = qWords.join('_');
  const byName = roster.filter((h) =>
    h.nameWords.join('_') === qName || (qWords.length === 1 && h.nameWords.includes(qName)));
  if (byName.length === 1) return { id: byName[0].id };
  if (byName.length > 1) return { error: 'ambiguous', candidates: byName.map((h) => h.id) };

  const lower = String(input).trim().toLowerCase();
  const nicknamed = (HERO_NICKNAMES as Record<string, string>)[lower]?.toLowerCase();
  const byNickname = roster.find((h) => h.key === nicknamed) ?? roster.find((h) => h.shortName === lower);
  return byNickname ? { id: byNickname.id } : { error: 'unknown' };
}

export type CleanResult =
  | { ok: true; value: TierListContent }
  | { ok: false; problems: string[] };

/**
 * Check a list someone typed or an assistant read off a picture, and turn its
 * hero names into ids. Nothing is dropped or guessed: every hero that could
 * not be placed is named in `problems`, and the list is refused as a whole.
 */
export function cleanTierList(input: unknown): CleanResult {
  const raw = (input ?? {}) as { name?: unknown; format?: unknown; tiers?: unknown };
  const problems: string[] = [];

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) problems.push('The list needs a name.');
  else if (name.length > TIER_LIST_NAME_MAX) problems.push(`The name can be at most ${TIER_LIST_NAME_MAX} characters.`);

  const format = (raw.format ?? 'cc') as TierListFormat;
  if (!TIER_LIST_FORMATS.includes(format)) {
    return { ok: false, problems: [...problems, `Unknown format "${String(raw.format)}". Use one of: ${TIER_LIST_FORMATS.join(', ')}.`] };
  }

  const rawTiers = raw.tiers == null ? [] : raw.tiers;
  if (!Array.isArray(rawTiers)) return { ok: false, problems: [...problems, 'Tiers must be a list.'] };
  if (rawTiers.length > MAX_TIERS) problems.push(`A list can have at most ${MAX_TIERS} tiers.`);

  const placedIn = new Map<string, string>();
  const tiers: Tier[] = rawTiers.slice(0, MAX_TIERS).map((rawTier, index) => {
    const t = (rawTier ?? {}) as { label?: unknown; color?: unknown; heroes?: unknown };
    const label = typeof t.label === 'string' ? t.label.trim() : '';
    const where = label || `tier ${index + 1}`;
    if (!label) problems.push(`Tier ${index + 1} needs a label.`);
    else if (label.length > TIER_LABEL_MAX) problems.push(`The label "${label}" can be at most ${TIER_LABEL_MAX} characters.`);

    let color = TIER_COLORS[Math.min(index, TIER_COLORS.length - 1)];
    if (t.color != null) {
      if (TIER_COLORS.includes(t.color as TierColor)) color = t.color as TierColor;
      else problems.push(`Unknown colour "${String(t.color)}" on ${where}. Use one of: ${TIER_COLORS.join(', ')}.`);
    }

    const heroes: string[] = [];
    for (const entry of Array.isArray(t.heroes) ? t.heroes : []) {
      const written = String(entry ?? '');
      const resolved = resolveTierListHero(written, format);
      if ('error' in resolved) {
        problems.push(resolved.error === 'ambiguous'
          ? `"${written}" in ${where}: several heroes fit. Use one of: ${resolved.candidates.join(', ')}.`
          : `"${written}" in ${where}: no hero by that name in this format.`);
        continue;
      }
      const already = placedIn.get(resolved.id);
      if (already !== undefined) {
        problems.push(`${describeHero(resolved.id).name} is in the list twice (${already} and ${where}).`);
        continue;
      }
      placedIn.set(resolved.id, where);
      heroes.push(resolved.id);
    }
    return { label, color, heroes };
  });

  return problems.length > 0 ? { ok: false, problems } : { ok: true, value: { name, format, tiers } };
}

export interface HeroRecord extends WinLoss { hero: string; pct: number | null }

export interface TierComparison {
  tiers: Array<{ label: string; color: TierColor; total: WinLoss; heroes: HeroRecord[] }>;
  /** Heroes played against that the list does not rank, most played first. */
  unlisted: HeroRecord[];
}

/**
 * A player's record (games and wins per opposing hero) laid over a tier list:
 * every hero of every tier in the list's own order, with the record against it
 * (none = 0 games, pct null), and the record against each tier as a whole.
 */
export function compareWithTierList(cells: Record<string, WinLoss>, tiers: Tier[]): TierComparison {
  const listed = new Set<string>();
  const record = (hero: string): HeroRecord => {
    const { games = 0, wins = 0 } = cells[hero] ?? {};
    return { hero, games, wins, pct: winRatePct(wins, games) };
  };
  const compared = tiers.map((tier) => {
    const heroes = tier.heroes.map((hero) => { listed.add(hero); return record(hero); });
    const total = heroes.reduce<WinLoss>((sum, h) => ({ games: sum.games + h.games, wins: sum.wins + h.wins }), { games: 0, wins: 0 });
    return { label: tier.label, color: tier.color, total, heroes };
  });
  const unlisted = Object.keys(cells)
    .filter((hero) => !listed.has(hero) && cells[hero].games > 0)
    .map(record)
    .sort((a, b) => b.games - a.games || a.hero.localeCompare(b.hero));
  return { tiers: compared, unlisted };
}

/**
 * The editor's one move: take a hero out of wherever it is and put it in tier
 * `toTier` — before `beforeHero` when given, else at the end. `toTier` null
 * takes it off the list. Returns new tiers; the ones passed in are untouched.
 */
export function moveHero<T extends { heroes: string[] }>(
  tiers: T[], hero: string, toTier: number | null, beforeHero?: string,
): T[] {
  if (beforeHero === hero) return tiers;
  return tiers.map((tier, index) => {
    const heroes = tier.heroes.filter((h) => h !== hero);
    if (index === toTier) {
      const at = beforeHero === undefined ? -1 : heroes.indexOf(beforeHero);
      heroes.splice(at === -1 ? heroes.length : at, 0, hero);
    }
    return { ...tier, heroes };
  });
}

/** Move a hero one place left (-1) or right (+1) inside its tier. */
export function nudgeHero<T extends { heroes: string[] }>(tiers: T[], hero: string, by: -1 | 1): T[] {
  return tiers.map((tier) => {
    const from = tier.heroes.indexOf(hero);
    const to = from + by;
    if (from === -1 || to < 0 || to >= tier.heroes.length) return tier;
    const heroes = [...tier.heroes];
    [heroes[from], heroes[to]] = [heroes[to], heroes[from]];
    return { ...tier, heroes };
  });
}
