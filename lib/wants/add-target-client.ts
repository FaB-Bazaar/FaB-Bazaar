/**
 * Browser-side access to the "adding to" wants list for code that is not a
 * React component (Volzar quick actions). Components use the hook
 * `hooks/useWantsAddTarget`, which shares the same list request.
 *
 * Implemented in `web-components/src/utils/wants-add-target.ts` (shared with
 * the article buylist block). Import from here in app code.
 */
export {
  loadWantsLists,
  resetWantsListsCache,
  currentWantsAddTarget,
  type WantsAddTargetList,
} from '../../web-components/src/utils/wants-add-target';
