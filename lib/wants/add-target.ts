/**
 * The wants list an "add to wants" action lands on when the surface does not
 * ask: the list the user last chose to add to, else Main.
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
  return target && listCount > 1 ? `Added to ${target.name}` : 'Added to your wants';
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
