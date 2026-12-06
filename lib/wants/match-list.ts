/**
 * Picking one of a user's wants lists from what a caller typed (MCP tools,
 * the Discord bot): an ID, or a name. Pure.
 *
 * Names match exactly (ignoring case and surrounding spaces) — never by
 * prefix, so a typo cannot land cards on the wrong list.
 */

interface ListRef {
  id: string;
  name: string;
}

export type MatchWantsListResult<T> =
  | { ok: true; /** null = the caller named no list */ list: T | null }
  | { ok: false; error: string };

export function matchWantsList<T extends ListRef>(
  lists: T[],
  query: { listId?: string | null; listName?: string | null }
): MatchWantsListResult<T> {
  const listId = query.listId?.trim();
  const listName = query.listName?.trim();
  const available = lists.map((l) => l.name).join(', ');

  if (listId) {
    const byId = lists.find((l) => l.id === listId);
    return byId
      ? { ok: true, list: byId }
      : { ok: false, error: `No wants list with id "${listId}". Your lists: ${available}.` };
  }

  if (!listName) return { ok: true, list: null };

  const wanted = listName.toLowerCase();
  const byName = lists.filter((l) => l.name.trim().toLowerCase() === wanted);

  if (byName.length === 1) return { ok: true, list: byName[0] };
  if (byName.length === 0) {
    return { ok: false, error: `No wants list named "${listName}". Your lists: ${available}.` };
  }
  return {
    ok: false,
    error: `More than one wants list is named "${listName}". Pass listId instead: ${byName
      .map((l) => `${l.name} (${l.id})`)
      .join(', ')}.`,
  };
}
