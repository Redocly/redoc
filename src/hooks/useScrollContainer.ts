import { useEffect, useState } from 'react';
import { useAtomValue } from 'jotai';

import { IS_BROWSER } from '@redocly/theme/core/utils/dom';

import { redocMainContentAtom } from '../jotai/app.js';

const SCROLLABLE_OVERFLOW = new Set(['auto', 'scroll', 'overlay']);

/** Nearest ancestor whose box can actually overflow and scroll, ignoring `body`/`html`.
 *  An `overflow-y: auto` container with `scrollHeight <= clientHeight` never moves (`scroll` never
 *  fires on it), so claiming it would swallow `window` scrolling instead. */
export function findScrollContainerAncestor(element: HTMLElement | null): HTMLElement | null {
  if (!IS_BROWSER || !element) return null;
  let current = element.parentElement;
  while (current && current !== document.body && current !== document.documentElement) {
    if (
      SCROLLABLE_OVERFLOW.has(window.getComputedStyle(current).overflowY) &&
      current.scrollHeight > current.clientHeight
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

/** Resolves the scrolling element the docs live in, or null when the docs scroll with `window`. */
export function useScrollContainer(
  resolveScrollContainer: (() => HTMLElement | null) | undefined,
): HTMLElement | null {
  const mainContent = useAtomValue(redocMainContentAtom);
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!IS_BROWSER) return;
    const resolved = resolveScrollContainer?.() ?? findScrollContainerAncestor(mainContent);
    setTarget((prev) => (prev === resolved ? prev : resolved));
  }, [mainContent, resolveScrollContainer]);

  return target;
}
