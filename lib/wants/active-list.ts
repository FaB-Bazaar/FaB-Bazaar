/**
 * Which wants list the owner page (/wants) shows, and its address.
 * Pure, so the page and tests share it.
 *
 * A list is addressed by its ID — globally unique, like `/binder/<id>` —
 * never by its name or slug, which are only unique per user.
 */

interface ListRef {
  id: string;
  isDefault: boolean;
}

/**
 * The list whose ID is in `?list=<id>`; Main when none is given or the ID is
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

/** Main keeps the plain /wants address; any other list is addressed by ID. */
export function wantsPageHref(list: ListRef): string {
  return list.isDefault ? '/wants' : `/wants?list=${encodeURIComponent(list.id)}`;
}
