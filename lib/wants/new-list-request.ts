/**
 * "New list" can be asked for from anywhere (the navbar): the request is
 * handed to the wants page, which opens its create dialog.
 *
 * A flag in sessionStorage covers the case where the wants page is not
 * mounted yet (it reads and clears it on mount); the window event covers the
 * case where it already is.
 */
const FLAG = 'wants:new-list-requested';
export const NEW_WANTS_LIST_EVENT = 'wants:new-list';

/** Other parts of the app (the navbar) listen for this to refresh their lists. */
export const WANTS_LISTS_UPDATED_EVENT = 'wantsListsUpdated';

export function requestNewWantsList(): void {
  try {
    sessionStorage.setItem(FLAG, '1');
  } catch {
    /* storage unavailable: the event below still reaches a mounted page */
  }
  window.dispatchEvent(new Event(NEW_WANTS_LIST_EVENT));
}

/** True once per request. */
export function consumeNewWantsListRequest(): boolean {
  try {
    if (sessionStorage.getItem(FLAG) !== '1') return false;
    sessionStorage.removeItem(FLAG);
    return true;
  } catch {
    return false;
  }
}
