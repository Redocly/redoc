import { useSyncExternalStore } from 'react';

import { getReassertCount, subscribeReassert } from '../utils/url-channel.js';

function getReassertServerSnapshot(): number {
  return 0;
}

function subscribeNothing(): () => void {
  return () => {};
}

/** `enabled: false` returns `0` and subscribes to nothing. */
export function useUrlHashReassert(enabled = true): number {
  return useSyncExternalStore(
    enabled ? subscribeReassert : subscribeNothing,
    enabled ? getReassertCount : getReassertServerSnapshot,
    getReassertServerSnapshot,
  );
}
