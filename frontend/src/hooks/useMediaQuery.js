/**
 * Hook that follows a CSS media query, such as the screen being at least tablet-landscape wide.
 *
 * @author Kwasi Adabo Boakye
 */

import { useCallback, useSyncExternalStore } from 'react';

/**
 * Whether the media query matches now; the component re-renders when that changes (rotating a tablet, resizing).
 *
 * @param {string} query A media query, for example "(min-width: 1024px)".
 * @returns {boolean}
 */
export function useMediaQuery(query) {
  const subscribe = useCallback(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
