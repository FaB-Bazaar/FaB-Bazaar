/**
 * The wants list an "add to wants" action lands on when the surface does not
 * ask: the list the user last chose to add to, else Main.
 *
 * Lives here (not in lib/) because the article buylist block — a web
 * component in this bundle — needs it too; the app imports it through
 * `lib/wants/add-target.ts` and `lib/wants/add-target-client.ts`. Keep it free
 * of app imports.
 *
 * Most add buttons are one tap (a heart on a card), so instead of a chooser on
 * each one there is ONE remembered target, changed from the small "Adding to"
 * picker (`components/wants/WantsAddTargetPicker`) and named in every
 * confirmation. People with a single list never see any of it.
 */

interface ListRef {
  id: string;
  name: string;
  isDefault: boolean;
}

const STORAGE_KEY = 'wants:add-target';
/** Fired on `window` when the target changes, so every picker stays in step. */
export const WANTS_ADD_TARGET_EVENT = 'wants:add-target-changed';

/** The chosen list; Main when none was chosen or it no longer exists; null until lists load. */
export function resolveAddTarget<T extends ListRef>(lists: T[], storedId: string | null | undefined): T | null {
  if (lists.length === 0) return null;
  if (storedId) {
    const chosen = lists.find((l) => l.id === storedId);
    if (chosen) return chosen;
  }
  return lists.find((l) => l.isDefault) ?? lists[0];
}

/** Confirmation text: names the list only for someone who has more than one. */
export function addedToWantsMessage(target: Pick<ListRef, 'name'> | null, listCount: number): string {
  return target && listCount > 1 ? `Added to ${target.name}` : 'Added to wants';
}

export function readStoredAddTarget(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeAddTarget(listId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, listId);
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
  window.dispatchEvent(new Event(WANTS_ADD_TARGET_EVENT));
}

export interface WantsAddTargetList {
  id: string;
  name: string;
  isDefault: boolean;
}

// --- browser-side: the user's lists and where an add lands right now ---------

// One request shared by everything on the page that needs the user's lists.
let listsRequest: Promise<WantsAddTargetList[]> | null = null;

/** The signed-in user's wants lists ([] when signed out or on failure). */
export function loadWantsLists(force = false): Promise<WantsAddTargetList[]> {
  if (!listsRequest || force) {
    listsRequest = fetch('/api/wants/lists')
      .then((res) => res.json())
      .then((json) => (json?.success && Array.isArray(json.data) ? json.data : []))
      .catch(() => []);
  }
  return listsRequest;
}

/** Forget the cached lists (tests; the hook passes `force` instead). */
export function resetWantsListsCache(): void {
  listsRequest = null;
}

/**
 * Where an add lands right now.
 * - `listId`: pass to the add call; undefined = Main (the server's default)
 * - `name`: the list's name, for the confirmation; undefined if lists failed to load
 * - `hasChoice`: the user has more than one list, so the confirmation should name it
 */
export async function currentWantsAddTarget(): Promise<{
  listId: string | undefined;
  name: string | undefined;
  hasChoice: boolean;
}> {
  const lists = await loadWantsLists(true);
  const target = resolveAddTarget(lists, readStoredAddTarget());
  return {
    listId: target && !target.isDefault ? target.id : undefined,
    name: target?.name,
    hasChoice: lists.length > 1,
  };
}
