/**
 * Which wants list the owner page (/wants) shows, and its address.
 * Pure, so the page and tests share it.
 */

interface ListRef {
  id: string;
  slug: string;
  isDefault: boolean;
}

/**
 * The list named by `?list=<slug>`; Main when none is named or the named one
 * no longer exists; the first list if there is no Main; null with no lists.
 */
export function pickActiveList<T extends ListRef>(lists: T[], slug: string | null | undefined): T | null {
  if (lists.length === 0) return null;
  if (slug) {
    const named = lists.find((l) => l.slug === slug);
    if (named) return named;
  }
  return lists.find((l) => l.isDefault) ?? lists[0];
}

/** Main keeps the plain /wants address; any other list is named in it. */
export function wantsPageHref(list: Pick<ListRef, 'slug' | 'isDefault'>): string {
  return list.isDefault ? '/wants' : `/wants?list=${encodeURIComponent(list.slug)}`;
}
