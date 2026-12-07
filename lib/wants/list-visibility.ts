/**
 * The ONE set of wants-list visibility rules. Pure (no DB, no React).
 *
 * Mirrors `lib/binder/visibility.ts` and shares its level logic, with one
 * deliberate difference: a PRIVATE wants list counts only for its owner.
 * A hidden binder can still produce trade matches; a hidden wants list cannot.
 * So every use of a list by someone else needs a viewable level AND that
 * use's own flag.
 *
 * A list is one of two KINDS. A wants list is what you are looking to trade
 * for. A BUY list is what you will pay for (each card can carry an offer —
 * `lib/wants/offer-price.ts`): public by default and opened at its own
 * address, but for other people it is separate from everything "wants" — never
 * in who-wants, trade matching, the Discord wants views, or the owner's
 * combined wants page.
 *
 * SQL twin: `lib/services/postgres/wants/wants-list-visibility-sql.ts` —
 * change both together.
 */
import { isViewableLevel, type BinderVisibilityLevel } from '@/lib/binder/visibility';

export type WantsListVisibilityLevel = BinderVisibilityLevel; // 'public' | 'unlisted' | 'private'

/** What someone other than the owner is using the list for. */
export type WantsListPurpose = 'view' | 'whoWants' | 'matching' | 'discord';

export interface WantsListVisibility {
  level: WantsListVisibilityLevel;
  allowInMatching: boolean;
  allowWhoWants: boolean;
  allowDiscordCommands: boolean;
}

export type WantsListKind = 'wants' | 'buylist';

export interface WantsListVisibilityInput {
  userId?: string;
  /** Omitted = a wants list. */
  kind?: string | null;
  visibility?: {
    level?: string | null;
    allowInMatching?: boolean;
    allowWhoWants?: boolean;
    allowDiscordCommands?: boolean;
  } | null;
}

/**
 * May `viewerId` use this wants list for `purpose`? The owner always may.
 *
 * - view:     public or unlisted (a buy list too — at its own address)
 * - whoWants: viewable AND allowWhoWants     — never a buy list
 * - matching: viewable AND allowInMatching   — never a buy list
 * - discord:  viewable AND allowDiscordCommands — never a buy list
 */
export function canAccessWantsList(
  list: WantsListVisibilityInput,
  purpose: WantsListPurpose,
  viewerId?: string | null
): boolean {
  if (viewerId && list.userId && viewerId === list.userId) return true;
  if (!isViewableLevel(list.visibility?.level)) return false;
  if (purpose === 'view') return true;
  // Everything else is a "wants" use, which a buy list is kept out of.
  if (list.kind === 'buylist') return false;

  switch (purpose) {
    case 'whoWants':
      return list.visibility?.allowWhoWants === true;
    case 'matching':
      return list.visibility?.allowInMatching === true;
    case 'discord':
      return list.visibility?.allowDiscordCommands === true;
  }
}

/**
 * Is this list part of its owner's COMBINED wants as `viewerId` sees them
 * (the "/wants/<user>" page, link previews, the profile count)? The owner's
 * own combined view has everything; for anyone else only viewable WANTS lists
 * — a buy list is only ever seen at its own address.
 */
export function inCombinedWants(list: WantsListVisibilityInput, viewerId?: string | null): boolean {
  if (viewerId && list.userId && viewerId === list.userId) return true;
  return list.kind !== 'buylist' && isViewableLevel(list.visibility?.level);
}

const LEVELS: readonly string[] = ['public', 'unlisted', 'private'];
const FLAGS = ['allowInMatching', 'allowWhoWants', 'allowDiscordCommands'] as const;

/**
 * Validate a visibility change from a request: a real level (never `friends`)
 * and boolean flags only; anything else in the input is dropped.
 */
export function normalizeWantsListVisibility(
  input: Record<string, unknown>
): { ok: true; value: Partial<WantsListVisibility> } | { ok: false; error: string } {
  const value: Partial<WantsListVisibility> = {};

  if (input.level !== undefined) {
    if (typeof input.level !== 'string' || !LEVELS.includes(input.level)) {
      return { ok: false, error: 'Visibility must be public, unlisted or private' };
    }
    value.level = input.level as WantsListVisibilityLevel;
  }
  for (const flag of FLAGS) {
    if (typeof input[flag] === 'boolean') value[flag] = input[flag] as boolean;
  }
  return { ok: true, value };
}

/** How a new list starts out; anything else is changed in its settings afterwards. */
export const WANTS_LIST_PRESETS: Record<
  'public' | 'buyList',
  { kind: WantsListKind; visibility: WantsListVisibility; hideValue: boolean }
> = {
  /** A wants list: public, and used for trade matching and who-wants. */
  public: {
    kind: 'wants',
    visibility: { level: 'public', allowInMatching: true, allowWhoWants: true, allowDiscordCommands: true },
    hideValue: false,
  },
  /** A buy list: public, with a price on each card, kept out of everything "wants". */
  buyList: {
    kind: 'buylist',
    visibility: { level: 'public', allowInMatching: true, allowWhoWants: true, allowDiscordCommands: true },
    hideValue: false,
  },
};

/**
 * Owner-facing notice for "copy / share this list's link": a private list's
 * link only works for its owner, so say so and name the fix instead of letting
 * the person they send it to hit "this list is private". Null when the link
 * works for other people. (Same idea as `shareLinkNotice` for binders.)
 */
export function wantsListShareNotice(
  list: WantsListVisibilityInput
): { title: string; description: string } | null {
  if (isViewableLevel(list.visibility?.level)) return null;
  return {
    title: 'This list is private',
    description:
      'Link copied, but only you can open it. Set the list to Unlisted or Public in its settings so other people can view it.',
  };
}

/** One plain line per level, for the settings dialog. */
export function describeWantsListVisibility(level: WantsListVisibilityLevel, kind: WantsListKind = 'wants'): string {
  if (kind === 'buylist') {
    switch (level) {
      case 'public':
        return 'Anyone can see this buy list and your prices.';
      case 'unlisted':
        return 'Only people with the link can open this buy list.';
      case 'private':
        return 'Only you can see this buy list.';
    }
  }
  switch (level) {
    case 'public':
      return 'Anyone can see this list, and it counts for trade matching and "who wants".';
    case 'unlisted':
      return 'Only people with the link can open it. It still counts for trade matching and "who wants" unless you switch those off.';
    case 'private':
      return 'Only you can see this list. It still counts for your own matches, but nobody else sees or matches against it.';
  }
}
