/**
 * SQL twins of the wants-list rules for someone who is NOT the owner
 * (`lib/wants/list-visibility.ts`: `canAccessWantsList`, `inCombinedWants`).
 * Change both together.
 *
 * A private list counts only for its owner, so every purpose needs a viewable
 * level as well as its own flag. A BUY list is kept out of everything "wants":
 * it can be viewed at its own address, nothing more.
 */
import { and, eq, inArray, type SQL } from 'drizzle-orm';
import { wantsLists } from '@/lib/postgres/schema';
import { VIEWABLE_LEVELS } from '@/lib/binder/visibility';
import type { WantsListPurpose } from '@/lib/wants/list-visibility';

const viewable = () => inArray(wantsLists.visibilityLevel, VIEWABLE_LEVELS as Array<'public' | 'unlisted'>);
const isWantsKind = () => eq(wantsLists.kind, 'wants');

/** Condition on `wants_lists`: open to a non-owner for `purpose` (canAccessWantsList). */
export function wantsListOpenToSql(purpose: WantsListPurpose): SQL {
  switch (purpose) {
    case 'view':
      return viewable();
    case 'whoWants':
      return and(viewable(), isWantsKind(), eq(wantsLists.allowWhoWants, true))!;
    case 'matching':
      return and(viewable(), isWantsKind(), eq(wantsLists.allowInMatching, true))!;
    case 'discord':
      return and(viewable(), isWantsKind(), eq(wantsLists.allowDiscordCommands, true))!;
  }
}

/**
 * Condition on `wants_lists`: part of its owner's COMBINED wants as a
 * non-owner sees them for `purpose` (inCombinedWants) — never a buy list,
 * which is only read at its own address.
 */
export function wantsListInCombinedSql(purpose: WantsListPurpose): SQL {
  return and(wantsListOpenToSql(purpose), isWantsKind())!;
}
