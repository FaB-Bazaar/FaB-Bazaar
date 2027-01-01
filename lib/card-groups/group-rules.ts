/**
 * Card groups (migration 0149): a named set of cards defined by a search, e.g.
 * "Cheap pressure boost attacks" = boost, attack, cost 1 or less, 4+ power.
 * The search is the /tags page's own filters, stored as its URL query string,
 * so a group opens on /tags and picks up new cards that match later.
 *
 * A card shows the groups it is in as "similar cards"; a combo can name a
 * group as an ingredient instead of single cards.
 */

export const GROUP_NAME_MAX = 80;
export const GROUP_DESCRIPTION_MAX = 500;
/** A search this wide is not a group of similar cards. */
export const GROUP_MAX_CARDS = 300;

// The /tags URL parameters that choose WHICH cards match. Everything else
// (sort, view, columns, grouping) is how one visitor was looking at them, and
// `owned` depends on who is looking.
const FILTER_PARAMS = new Set([
  'q', 'mode', 'type', 'heroAge', 'classes', 'talents', 'talentless', 'pitch', 'keywords',
  'rarities', 'sets', 'pack', 'slots', 'tags', 'tagsAll', 'format',
  'costMin', 'costMax', 'powerMin', 'powerMax', 'defMin', 'defMax',
  'arcMin', 'arcMax', 'healthMin', 'healthMax',
]);

/** A group's search in one canonical form: filters only, sorted by name. */
export function normalizeGroupQuery(query: string): string {
  const input = new URLSearchParams(query.replace(/^\?/, ''));
  const kept: Array<[string, string]> = [];
  for (const [key, value] of input) {
    if (FILTER_PARAMS.has(key) && value.trim()) kept.push([key, value.trim()]);
  }
  kept.sort((a, b) => a[0].localeCompare(b[0]));
  return new URLSearchParams(kept).toString();
}

export function validateGroupText(
  input: { name?: unknown; description?: unknown },
): { ok: true; value: { name: string; description: string | null } } | { ok: false; error: string } {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) return { ok: false, error: 'A card group needs a name' };
  if (name.length > GROUP_NAME_MAX) return { ok: false, error: `Name is too long (${GROUP_NAME_MAX} characters at most)` };
  let description: string | null = null;
  if (input.description != null) {
    if (typeof input.description !== 'string') return { ok: false, error: 'Description must be text' };
    description = input.description.trim() || null;
    if (description && description.length > GROUP_DESCRIPTION_MAX) {
      return { ok: false, error: `Description is too long (${GROUP_DESCRIPTION_MAX} characters at most)` };
    }
  }
  return { ok: true, value: { name, description } };
}

/** How good a card is at a job, for a card inside a group and for a synergy ingredient. */
export const RATINGS = ['great', 'fine', 'playable'] as const;
export type Rating = typeof RATINGS[number];
export const isRating = (value: unknown): value is Rating => RATINGS.includes(value as Rating);
