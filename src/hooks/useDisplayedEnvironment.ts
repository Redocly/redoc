import { useSyncExternalStore } from 'react';
import { useAtomValue } from 'jotai';

import { environmentAtom, serverRenderEnvironmentAtom } from '../jotai/app.js';

const subscribeNever = () => () => undefined;

/** `true` in the server render and while React hydrates it; `false` in every other render. */
export function useIsHydrating(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => false,
    () => true,
  );
}

/**
 * The selected environment (`selection`), except in the server render and while React hydrates
 * it: then `serverRenderEnvironmentAtom`. A render that does not hydrate gets the selection at once.
 */
export function useDisplayedEnvironment(
  selection: typeof environmentAtom = environmentAtom,
): [Record<string, string>, string] {
  // A server render can come from a shared cache, so it never sees the reader's saved selection.
  const hydrating = useIsHydrating();
  return useAtomValue(hydrating ? serverRenderEnvironmentAtom : selection);
}
