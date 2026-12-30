import { useSyncExternalStore } from 'react';

import { isUrlSilentlyReplaced, subscribeUrlHash } from '../utils/url-channel.js';
import { deepLinkHash } from '../utils/deepLinkHash.js';

type Options = {
  trackSilentReplaces?: boolean;
  /** `false` returns `''` and subscribes to nothing. Defaults to `true`. */
  enabled?: boolean;
};

/** Avoids `useLocation()`, which re-renders every consumer on any URL change even when the
 *  hash is unchanged. */
function subscribeHash(callback: () => void): () => void {
  return subscribeUrlHash(callback);
}

function subscribeHashWithSilentReplaces(callback: () => void): () => void {
  return subscribeUrlHash(callback, { trackSilentReplaces: true });
}

function getHashSnapshot(): string {
  if (typeof window === 'undefined' || isUrlSilentlyReplaced()) return '';
  return deepLinkHash(window.location.hash);
}

function getHashSnapshotWithSilentReplaces(): string {
  if (typeof window === 'undefined') return '';
  return deepLinkHash(window.location.hash);
}

function getHashServerSnapshot(): string {
  return '';
}

function subscribeNothing(): () => void {
  return () => {};
}

/** Current URL hash. Under Redoc standalone's hash router (`#/route#deep-link`) only the
 *  trailing deep-link part, or `''` when the fragment holds a route alone. `''` after
 *  `replaceUrlSilently`, whose hash is no link the reader followed, unless `trackSilentReplaces`
 *  is set. */
export function useUrlHash(options?: Options): string {
  const enabled = options?.enabled ?? true;
  return useSyncExternalStore(
    !enabled
      ? subscribeNothing
      : options?.trackSilentReplaces
        ? subscribeHashWithSilentReplaces
        : subscribeHash,
    !enabled
      ? getHashServerSnapshot
      : options?.trackSilentReplaces
        ? getHashSnapshotWithSilentReplaces
        : getHashSnapshot,
    getHashServerSnapshot,
  );
}
