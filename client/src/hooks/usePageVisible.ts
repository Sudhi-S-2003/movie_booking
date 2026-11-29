import { useSyncExternalStore } from 'react';

/** True while the tab is visible AND the window has focus. */
export const isPageActive = () =>
  typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus();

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
