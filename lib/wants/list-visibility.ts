/**
 * The ONE set of wants-list visibility rules. Pure (no DB, no React).
 *
 * Mirrors `lib/binder/visibility.ts` and shares its level logic, with one
 * deliberate difference: a PRIVATE wants list counts only for its owner.
 * A hidden binder can still produce trade matches; a hidden wants list cannot.
 * So every use of a list by someone else needs a viewable level AND that
 * use's own flag.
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

export interface WantsListVisibilityInput {
  userId?: string;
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
 * - view:     public or unlisted
 * - whoWants: viewable AND allowWhoWants
 * - matching: viewable AND allowInMatching
 * - discord:  viewable AND allowDiscordCommands
 */
export function canAccessWantsList(
  list: WantsListVisibilityInput,
  purpose: WantsListPurpose,
  viewerId?: string | null
): boolean {
  if (viewerId && list.userId && viewerId === list.userId) return true;
  if (!isViewableLevel(list.visibility?.level)) return false;

  switch (purpose) {
    case 'view':
      return true;
    case 'whoWants':
      return list.visibility?.allowWhoWants === true;
    case 'matching':
      return list.visibility?.allowInMatching === true;
    case 'discord':
      return list.visibility?.allowDiscordCommands === true;
  }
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

/** Starting points offered when a list is created; "custom" is any other mix. */
export const WANTS_LIST_PRESETS: Record<
  'public' | 'privateBuyList',
  { visibility: WantsListVisibility; hideValue: boolean }
> = {
  public: {
    visibility: { level: 'public', allowInMatching: true, allowWhoWants: true, allowDiscordCommands: true },
    hideValue: false,
  },
  privateBuyList: {
    visibility: { level: 'private', allowInMatching: false, allowWhoWants: false, allowDiscordCommands: false },
    hideValue: true,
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
export function describeWantsListVisibility(level: WantsListVisibilityLevel): string {
  switch (level) {
    case 'public':
      return 'Anyone can see this list, and it counts for trade matching and "who wants".';
    case 'unlisted':
      return 'Only people with the link can open it. It still counts for trade matching and "who wants" unless you switch those off.';
    case 'private':
      return 'Only you can see this list. It still counts for your own matches, but nobody else sees or matches against it.';
  }
}
