/**
 * Which wants list the owner's page shows, and each list's address.
 * Pure, so the pages and tests share it.
 *
 * Like binders, a list has ONE address — `/wants/list/<id>` — for its owner
 * (editable) and for visitors (read-only), by its globally unique ID, never by
 * its name or slug (only unique per user). `/wants` is the owner's shortcut to
 * their Main list.
 */

interface ListRef {
  id: string;
  isDefault: boolean;
}

/**
 * The list with the asked-for ID; Main when none is asked for or the ID is
 * not one of the lists (deleted, or someone else's); the first list if there
 * is no Main; null with no lists.
 */
export function pickActiveList<T extends ListRef>(lists: T[], listId: string | null | undefined): T | null {
  if (lists.length === 0) return null;
  if (listId) {
    const named = lists.find((l) => l.id === listId);
    if (named) return named;
  }
  return lists.find((l) => l.isDefault) ?? lists[0];
}

/** The address anyone can open for a list — Main included. */
export function wantsListShareHref(list: Pick<ListRef, 'id'>): string {
  return `/wants/list/${encodeURIComponent(list.id)}`;
}

/** Where the OWNER goes when they pick a list: Main keeps the plain /wants. */
export function wantsPageHref(list: ListRef): string {
  return list.isDefault ? '/wants' : wantsListShareHref(list);
}
