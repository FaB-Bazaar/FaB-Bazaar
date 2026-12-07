/**
 * The wants list an "add to wants" action lands on when the surface does not
 * ask (the remembered "adding to" list, else Main).
 *
 * The rules live in `web-components/src/utils/wants-add-target.ts`, because
 * the article buylist block (a web component) shares them. Import from here
 * in app code.
 */
export {
  WANTS_ADD_TARGET_EVENT,
  resolveAddTarget,
  addedToWantsMessage,
  readStoredAddTarget,
  storeAddTarget,
} from '../../web-components/src/utils/wants-add-target';
