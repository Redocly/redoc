import { useSyncExternalStore } from 'react';

let reassertCount = 0;
const reassertListeners = new Set<() => void>();

export function reassertUrlHash(): void {
  reassertCount += 1;
  for (const listener of reassertListeners) listener();
}

function subscribeReassert(callback: () => void): () => void {
  reassertListeners.add(callback);
  return () => {
    reassertListeners.delete(callback);
  };
}

function getReassertCount(): number {
  return reassertCount;
}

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
