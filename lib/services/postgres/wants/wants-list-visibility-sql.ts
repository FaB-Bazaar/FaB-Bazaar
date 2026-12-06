/**
 * SQL twin of `canAccessWantsList` for someone who is NOT the owner
 * (`lib/wants/list-visibility.ts`). Change both together.
 *
 * A private list counts only for its owner, so every purpose needs a viewable
 * level as well as its own flag.
 */
import { and, eq, inArray, type SQL } from 'drizzle-orm';
import { wantsLists } from '@/lib/postgres/schema';
import { VIEWABLE_LEVELS } from '@/lib/binder/visibility';
import type { WantsListPurpose } from '@/lib/wants/list-visibility';

/** Condition on `wants_lists`: open to a non-owner for `purpose`. */
export function wantsListOpenToSql(purpose: WantsListPurpose): SQL {
  const viewable = inArray(wantsLists.visibilityLevel, VIEWABLE_LEVELS as Array<'public' | 'unlisted'>);
  switch (purpose) {
    case 'view':
      return viewable;
    case 'whoWants':
      return and(viewable, eq(wantsLists.allowWhoWants, true))!;
    case 'matching':
      return and(viewable, eq(wantsLists.allowInMatching, true))!;
    case 'discord':
      return and(viewable, eq(wantsLists.allowDiscordCommands, true))!;
  }
}
