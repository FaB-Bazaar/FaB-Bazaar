/**
 * Sort orders for the deck page's Cmd+K focus overlay (and the lightbox's ←/→
 * walk through it). Input arrives in deck order — the pitch sections, red first.
 */

export type FocusSortMode = 'grouped' | 'pitch' | 'name' | 'cost' | 'power' | 'count' | 'price';

export const FOCUS_SORT_OPTIONS: ReadonlyArray<{ value: FocusSortMode; label: string }> = [
  { value: 'grouped', label: 'Group by card' },
  { value: 'pitch', label: 'Pitch (red → blue)' },
  { value: 'name', label: 'Name (A → Z)' },
  { value: 'cost', label: 'Cost (low → high)' },
  { value: 'power', label: 'Power (high → low)' },
  { value: 'count', label: 'Copies (most first)' },
  { value: 'price', label: 'Price (high → low)' },
];

export function isFocusSortMode(v: unknown): v is FocusSortMode {
  return FOCUS_SORT_OPTIONS.some(o => o.value === v);
}

export interface FocusSortCard {
  name: string;
  pitch: number | null;
  cost: number | null;
  power: number | null;
  count: number;
  /** TCGplayer low — THE price (CLAUDE.md). */
  tcgLow?: number;
}

/** Every copy of a name together (red → blue), names in first-seen order. */
function grouped<T extends FocusSortCard>(cards: readonly T[]): T[] {
  const rank = new Map<string, number>();
  cards.forEach(c => { if (!rank.has(c.name)) rank.set(c.name, rank.size); });
  return cards
    .map((c, i) => ({ c, i }))
    .sort((a, b) =>
      rank.get(a.c.name)! - rank.get(b.c.name)!
      || (a.c.pitch ?? 0) - (b.c.pitch ?? 0)
      || a.i - b.i)
    .map(({ c }) => c);
}

/** Returns a new array; ties always fall back to the grouped order. */
export function sortFocusCards<T extends FocusSortCard>(cards: readonly T[], mode: FocusSortMode): T[] {
  if (mode === 'pitch') return [...cards];
  const base = grouped(cards);
  if (mode === 'grouped') return base;
  const key = (c: T): number => {
    switch (mode) {
      case 'cost': return c.cost ?? Number.POSITIVE_INFINITY;
      case 'power': return -(c.power ?? Number.NEGATIVE_INFINITY);
      case 'count': return -c.count;
      case 'price': return c.tcgLow == null ? Number.POSITIVE_INFINITY : -c.tcgLow;
      default: return 0;
    }
  };
  if (mode === 'name') {
    return base
      .map((c, i) => ({ c, i }))
      .sort((a, b) => a.c.name.localeCompare(b.c.name) || a.i - b.i)
      .map(({ c }) => c);
  }
  return base
    .map((c, i) => ({ c, i, k: key(c) }))
    .sort((a, b) => (a.k === b.k ? 0 : a.k < b.k ? -1 : 1) || a.i - b.i)
    .map(({ c }) => c);
}
