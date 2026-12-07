/**
 * Which wants lists the navbar's Wants menu shows. Pure.
 *
 * Same idea as binders and decks: pin the lists you want in the menu. With
 * nothing pinned the menu shows your lists; once any is pinned it shows Main
 * plus the pinned ones. A long menu is capped — "My Wants" has them all.
 */

interface NavList {
  isDefault: boolean;
  pinnedInNav?: boolean;
}

export const NAV_WANTS_LIMIT = 8;

export function navWantsLists<T extends NavList>(lists: T[]): {
  shown: T[];
  /** Lists left out of the menu (not pinned, or past the cap). */
  hidden: number;
  /** True when the menu is showing the user's pins rather than everything. */
  usingPins: boolean;
} {
  const usingPins = lists.some((l) => l.pinnedInNav);
  const wanted = usingPins ? lists.filter((l) => l.isDefault || l.pinnedInNav) : lists;
  const shown = wanted.slice(0, NAV_WANTS_LIMIT);
  return { shown, hidden: lists.length - shown.length, usingPins };
}
