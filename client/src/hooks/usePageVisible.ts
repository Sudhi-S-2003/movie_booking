import { useSyncExternalStore } from 'react';

/** Running inside another site's iframe (e.g. a website's embedded guest chat). */
const isEmbedded = (() => {
  try { return typeof window !== 'undefined' && window.self !== window.top; } catch { return true; } // cross-origin parent
})();

/**
 * True while the user can actually be reading the page: the tab is visible
 * AND the window has focus. Embedded in an iframe, `document.hasFocus()` is
 * only true while focus is inside the frame, so a visitor reading a reply on
 * the host page (without clicking into the chat) would never count as having
 * read it. There, a visible tab is enough.
 */
export const isPageActive = () =>
  typeof document !== 'undefined'
  && document.visibilityState === 'visible'
  && (isEmbedded || document.hasFocus());

const subscribe = (cb: () => void) => {
  document.addEventListener('visibilitychange', cb);
  window.addEventListener('focus', cb);
  window.addEventListener('blur', cb);
  return () => {
    document.removeEventListener('visibilitychange', cb);
    window.removeEventListener('focus', cb);
    window.removeEventListener('blur', cb);
  };
};

/** Reactive `isPageActive()`. */
export const usePageVisible = () => useSyncExternalStore(subscribe, isPageActive, () => false);
