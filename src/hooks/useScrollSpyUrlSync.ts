import { useCallback, useEffect } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { useHref, useLocation } from 'react-router';

import {
  ACTIVE_SECTION_CHANGE_EVENT,
  useActiveSectionId,
} from '@redocly/theme/core/hooks/use-active-section-id';
import { IS_BROWSER } from '@redocly/theme/core/utils/dom';

import { activeScrollSectionAtom } from '../jotai/app.js';
import { routeIndexAtom } from '../jotai/routes.js';
import { routingBasePathAtom } from '../jotai/store.js';
import { resolveShownRoute } from '../utils/routing.js';
import { encodeBackSlashes } from '../utils/string.js';
import { normalizePath } from '../utils/url.js';
import { currentHistoryKey } from '../utils/router-history.js';
import { replaceUrlSilently } from '../utils/url-channel.js';
import { useUserScrollIntent } from './useUserScrollIntent.js';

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
  const navigatedSectionId = resolveShownRoute(routeIndex, location.pathname)?.path;
  const landingSectionId = routeIndex.landingPage?.path;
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

    // The top of the page always wins: the base path, or the landing entry of a hidden overview,
    // whose path the URL of any entry under it includes. Any other section only when the URL
    // doesn't already show it.
    if (
      activeSectionId === routingBasePath ||
      activeSectionId === landingSectionId ||
      (!window.location.pathname.includes(activeSectionId) &&
        !window.location.hash.includes(activeSectionId))
    ) {
      replaceUrlSilently(sectionHref);
    }
  }, [
    activeSectionId,
    sectionHref,
    routingBasePath,
    landingSectionId,
    setActiveScrollSection,
    userScrolled,
    location.key,
  ]);
}
