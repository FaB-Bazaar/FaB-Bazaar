/**
 * The ONE set of binder visibility rules. Pure (no DB, no React) so services,
 * routes, Discord handlers and components can all import it.
 *
 * `visibility.level` is the source of truth. The legacy `isPublic` boolean is
 * derived from it by the database (generated column, migration 0141) and is
 * only read here as a fallback for objects that carry no level at all.
 *
 * SQL twins of these rules live in
 * `lib/services/postgres/binder/visibility-sql.ts` — change both together.
 */

export type BinderVisibilityLevel = 'public' | 'unlisted' | 'private';

/** What a non-owner is trying to do with the binder. */
export type BinderAccessPurpose = 'view' | 'whoHas' | 'matching' | 'discord';

interface VisibilityLike {
  level?: string | null;
  allowInMatching?: boolean;
  allowWhoHas?: boolean;
  allowDiscordCommands?: boolean;
}

export interface BinderVisibilityInput {
  userId?: string;
  isPublic?: boolean | null;
  visibility?: VisibilityLike | null;
}

/** Levels other people can open (unlisted = by link). */
export const VIEWABLE_LEVELS: readonly string[] = ['public', 'unlisted'];

export function isViewableLevel(level: string | null | undefined): boolean {
  return !!level && VIEWABLE_LEVELS.includes(level);
}

/**
 * The binder's effective level. Anything that is not public/unlisted
 * (private, the unused `friends`, unknown values) is private.
 */
export function resolveVisibilityLevel(binder: BinderVisibilityInput): BinderVisibilityLevel {
  const level = binder.visibility?.level;
  if (level) return isViewableLevel(level) ? (level as BinderVisibilityLevel) : 'private';
  return binder.isPublic === true ? 'public' : 'private';
}

/**
 * May `viewerId` use this binder for `purpose`? The owner always may.
 *
 * - view:     public or unlisted
 * - whoHas:   viewable AND allowWhoHas (it names the owner to strangers)
 * - matching: allowInMatching alone — a hidden binder can still produce trade
 *             matches; the trade page shows them without a link
 * - discord:  viewable AND allowDiscordCommands (a private binder is shown
 *             through Discord to its owner only)
 */
export function canAccessBinder(
  binder: BinderVisibilityInput,
  purpose: BinderAccessPurpose,
  viewerId?: string | null
): boolean {
  if (viewerId && binder.userId && viewerId === binder.userId) return true;

  const viewable = isViewableLevel(resolveVisibilityLevel(binder));
  switch (purpose) {
    case 'view':
      return viewable;
    case 'whoHas':
      return viewable && binder.visibility?.allowWhoHas === true;
    case 'matching':
      return binder.visibility?.allowInMatching === true;
    case 'discord':
      return viewable && binder.visibility?.allowDiscordCommands === true;
  }
}

/** Level to store for a new binder. A legacy `isPublic: false` means private. */
export function levelForCreate(data: {
  isPublic?: boolean;
  visibility?: VisibilityLike | null;
}): BinderVisibilityLevel {
  const level = data.visibility?.level;
  if (level) return isViewableLevel(level) ? (level as BinderVisibilityLevel) : 'private';
  return data.isPublic === false ? 'private' : 'public';
}

/**
 * Level to store for an update, or undefined when the update leaves visibility
 * alone. A given level wins; a legacy `isPublic` alone is translated
 * (true keeps an unlisted binder unlisted).
 */
export function levelForUpdate(
  currentLevel: string | null | undefined,
  updates: { isPublic?: boolean; visibility?: VisibilityLike | null }
): BinderVisibilityLevel | undefined {
  const level = updates.visibility?.level;
  if (level) return isViewableLevel(level) ? (level as BinderVisibilityLevel) : 'private';
  if (updates.isPublic === false) return 'private';
  if (updates.isPublic === true) {
    return isViewableLevel(currentLevel) ? (currentLevel as BinderVisibilityLevel) : 'public';
  }
  return undefined;
}

/**
 * Owner-facing notice for "copy / share this binder's link": when the binder
 * is private the link only works for the owner, so say so and name the fix
 * instead of letting the recipient hit an access error. Null when the link
 * works for other people.
 */
export function shareLinkNotice(
  binder: BinderVisibilityInput
): { title: string; description: string } | null {
  if (isViewableLevel(resolveVisibilityLevel(binder))) return null;
  return {
    title: 'This binder is private',
    description:
      'Link copied, but only you can open it. Set visibility to Unlisted or Public in the binder settings so other people can view it.',
  };
}

/**
 * Owner-facing hint for a binder whose for-trade cards other people cannot
 * find. Meant for a quiet inline label (never a toast or modal): null when
 * there is nothing for trade or nothing is hidden.
 */
export function tradeDiscoveryHint(
  binder: BinderVisibilityInput,
  forTradeCount: number
): { label: string; detail: string } | null {
  if (!(forTradeCount > 0)) return null;

  const inWhoHas = canAccessBinder(binder, 'whoHas');
  const inMatching = canAccessBinder(binder, 'matching');
  if (inWhoHas && inMatching) return null;

  const isPrivate = !isViewableLevel(resolveVisibilityLevel(binder));
  const whoHasReason = isPrivate
    ? 'this binder is private'
    : '"Who has" is turned off for this binder';

  if (!inWhoHas && !inMatching) {
    return {
      label: 'hidden from trade search',
      detail: `Other people can't find these for-trade cards: ${whoHasReason} and trade matching is turned off. Change this in the binder settings.`,
    };
  }
  if (!inWhoHas) {
    return {
      label: 'hidden from "who has"',
      detail: `These for-trade cards don't show up when people search who has a card, because ${whoHasReason}. Change this in the binder settings.`,
    };
  }
  return {
    label: 'hidden from trade matching',
    detail: 'These for-trade cards are left out of trade matches because trade matching is turned off for this binder. Change this in the binder settings.',
  };
}
