import { useCallback, useEffect } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { useHref, useLocation } from 'react-router';

import {
  ACTIVE_SECTION_CHANGE_EVENT,
  IS_BROWSER,
  useActiveSectionId,
} from '@redocly/theme/core/openapi';

import { activeScrollSectionAtom } from '../jotai/app.js';
import { routeIndexAtom } from '../jotai/routes.js';
import { routingBasePathAtom } from '../jotai/store.js';
import { resolveRouteByPathname } from '../utils/routing.js';
import { encodeBackSlashes } from '../utils/string.js';
import { normalizePath } from '../utils/url.js';
import { currentHistoryKey, useUserScrollIntent } from './useUserScrollIntent.js';
import { URL_REPLACE_EVENT } from './useRouterHashBridge.js';

/** Rewrites the URL, keeping the router's history state, without router/native events, then
 *  lets the router-hash bridge re-sync its guard ref (subscribers are deliberately not notified). */
function replaceUrlSilently(url: string): void {
  window.history.replaceState(window.history.state, '', url);
  window.dispatchEvent(new Event(URL_REPLACE_EVENT));
}

/** Silently rewrites the URL to the section under the viewport while scrolling, and announces
 *  the active section to a host-rendered sidebar via `ACTIVE_SECTION_CHANGE_EVENT`.
 *  Mounted once in `RouterSubscribers` so it runs in every host. */
export function useScrollSpyUrlSync(): void {
  const location = useLocation();
  const setAtom = useSetAtom(activeScrollSectionAtom);
  const setActiveScrollSection = useCallback(
    (sectionId: string | null): void => {
      setAtom(sectionId);
      window.dispatchEvent(new CustomEvent(ACTIVE_SECTION_CHANGE_EVENT, { detail: sectionId }));
    },
    [setAtom],
  );
  const routingBasePath = useAtomValue(routingBasePathAtom);
  const routeIndex = useAtomValue(routeIndexAtom);
  const navigatedSectionId = resolveRouteByPathname(routeIndex, location.pathname)?.path;
  const activeSectionId = useActiveSectionId(location, false, false, undefined, navigatedSectionId);

  // `#/section` under a hash router, `/section` under a browser router.
  const sectionHref = useHref(normalizePath(encodeBackSlashes(activeSectionId || '/')));

  // Gates the URL rewrite below so a deep-linked URL survives until the user scrolls.
  const userScrolled = useUserScrollIntent(location.key);

  // Drop any stale scroll-active value until the next scroll-spy update lands, and on unmount
  // so a page without API docs does not inherit the last section.
  useEffect(() => {
    setActiveScrollSection(null);
    return () => setActiveScrollSection(null);
  }, [location.pathname, setActiveScrollSection]);

  useEffect(() => {
    if (!IS_BROWSER || !activeSectionId) return;

    // Until the user scrolls, the sidebar and the URL both stay on the freshly navigated
    // target: while the page settles the section under the reading line is a different one,
    // and a target at the end of the page never reaches that line at all.
    if (!userScrolled) return;
    // Between a navigation's history write and its commit the section under the line belongs to
    // the page being left; writing it would overwrite the URL the navigation just set.
    if (currentHistoryKey() !== location.key) return;

    setActiveScrollSection(activeSectionId);

    // The base path always wins; any other section only when the URL doesn't already show it.
    if (
      activeSectionId === routingBasePath ||
      (!window.location.pathname.includes(activeSectionId) &&
        !window.location.hash.includes(activeSectionId))
    ) {
      replaceUrlSilently(sectionHref);
    }
  }, [
    activeSectionId,
    sectionHref,
    routingBasePath,
    setActiveScrollSection,
    userScrolled,
    location.key,
  ]);
}
