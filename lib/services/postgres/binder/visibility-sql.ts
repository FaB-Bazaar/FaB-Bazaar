/**
 * SQL twins of the binder visibility rules in `lib/binder/visibility.ts`
 * (`canAccessBinder` for a NON-owner). Change both together.
 *
 * Every query that surfaces one person's binder contents to someone else
 * filters through `binderOpenToSql` instead of hand-writing flag checks.
 */
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { binders } from '@/lib/postgres/schema';
import { VIEWABLE_LEVELS, type BinderAccessPurpose } from '@/lib/binder/visibility';

type ViewableLevel = 'public' | 'unlisted';

/** Condition on the `binders` table: open to a non-owner for `purpose`. */
export function binderOpenToSql(purpose: BinderAccessPurpose): SQL {
  const viewable = inArray(binders.visibilityLevel, VIEWABLE_LEVELS as ViewableLevel[]);
  switch (purpose) {
    case 'view':
      return viewable;
    case 'whoHas':
      return and(viewable, eq(binders.allowWhoHas, true))!;
    case 'matching':
      return eq(binders.allowInMatching, true);
    case 'discord':
      return and(viewable, eq(binders.allowDiscordCommands, true))!;
  }
}

/**
 * Same rules for hand-written SQL where `binders` is aliased (`JOIN binders b`).
 * `alias` is a fixed identifier from our own code, never user input.
 */
export function binderOpenToRawSql(purpose: BinderAccessPurpose, alias: string): SQL {
  const viewable = `${alias}.visibility_level IN (${VIEWABLE_LEVELS.map((l) => `'${l}'`).join(', ')})`;
  switch (purpose) {
    case 'view':
      return sql.raw(viewable);
    case 'whoHas':
      return sql.raw(`(${viewable} AND ${alias}.allow_who_has = true)`);
    case 'matching':
      return sql.raw(`${alias}.allow_in_matching = true`);
    case 'discord':
      return sql.raw(`(${viewable} AND ${alias}.allow_discord_commands = true)`);
  }
}
