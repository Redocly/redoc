import { useCallback, useEffect, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { useHref, useLocation } from 'react-router';

import {
  ACTIVE_SECTION_CHANGE_EVENT,
  SECTION_READING_LINE_OFFSET,
  useActiveSectionId,
} from '@redocly/theme/core/hooks/use-active-section-id';
import { IS_BROWSER } from '@redocly/theme/core/utils/dom';
import { throttle } from '@redocly/theme/core/utils/timing';

import { activeScrollSectionAtom } from '../jotai/app.js';
import { routeIndexAtom } from '../jotai/routes.js';
import { globalOptionsAtom, routingBasePathAtom } from '../jotai/store.js';
import { resolveShownRoute } from '../utils/routing.js';
import { encodeBackSlashes } from '../utils/string.js';
import { normalizePath } from '../utils/url.js';
import { currentHistoryKey } from '../utils/router-history.js';
import { replaceUrlSilently } from '../utils/url-channel.js';
import { useUserScrollIntent } from './useUserScrollIntent.js';
import { useScrollContainer } from './useScrollContainer.js';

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
  const resolveScrollContainer = useAtomValue(globalOptionsAtom).scrollContainer;
  const scrollTarget = useScrollContainer(resolveScrollContainer);

  const windowActiveSectionId = useActiveSectionId(
    location,
    false,
    false,
    undefined,
    navigatedSectionId,
  );
  const containerActiveSectionId = useContainerActiveSectionId(
    scrollTarget,
    navigatedSectionId,
  );
  const activeSectionId = scrollTarget ? containerActiveSectionId : windowActiveSectionId;

  // `#/section` under a hash router, `/section` under a browser router.
  const sectionHref = useHref(normalizePath(encodeBackSlashes(activeSectionId || '/')));

  // Gates the URL rewrite below so a deep-linked URL survives until the user scrolls.
  const userScrolled = useUserScrollIntent(location.key, scrollTarget);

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

/** Active `data-section-id` inside an outer scrolling container (`@redocly/theme`'s
 *  `useActiveSectionId` reads `window.scrollY` and non-captured `window` scroll events, so it
 *  misses any element scroll). `null` scrollTarget means window scrolling is used. */
function useContainerActiveSectionId(
  scrollTarget: HTMLElement | null,
  pageEndSectionId?: string,
): string {
  const [itemId, setItemId] = useState('');

  useEffect(() => {
    if (!IS_BROWSER || !scrollTarget) return;

    const update = (): void => {
      const sections = scrollTarget.querySelectorAll('[data-section-id]');
      if (sections.length < 2) {
        setItemId('');
        return;
      }

      if (scrollTarget.scrollTop <= 0) {
        setItemId(sections[0].getAttribute('data-section-id') || '');
        return;
      }

      const containerRect = scrollTarget.getBoundingClientRect();
      const heightOffset = SECTION_READING_LINE_OFFSET;
      const onScreen = Array.from(sections).filter((section) => {
        const relTop = section.getBoundingClientRect().top - containerRect.top;
        return (
          relTop >= 0 &&
          relTop < scrollTarget.clientHeight &&
          !section.parentElement?.closest('[data-section-id]') &&
          !isSkippedContainerContent(section)
        );
      });

      if (
        scrollTarget.clientHeight > 0 &&
        scrollTarget.scrollTop + scrollTarget.clientHeight >= scrollTarget.scrollHeight - 1 &&
        onScreen.length > 0
      ) {
        const last =
          onScreen.find((s) => s.getAttribute('data-section-id') === pageEndSectionId) ??
          onScreen[onScreen.length - 1];
        setItemId(last.getAttribute('data-section-id') || '');
        return;
      }

      for (let i = 0; i < sections.length; i++) {
        const section = sections[i];
        const rect = section.getBoundingClientRect();
        const relTop = rect.top - containerRect.top;
        const relBottom = rect.bottom - containerRect.top;
        if (relTop < heightOffset && relBottom > heightOffset) {
          if (isSkippedContainerContent(section)) continue;
          setItemId(section.getAttribute('data-section-id') || '');
          return;
        }
      }
    };

    const scrollListener = throttle(update, 150);

    const onContentVisibilityChange = (event: Event): void => {
      if ('skipped' in event && event.skipped === false) {
        scrollListener();
      }
    };

    scrollTarget.addEventListener('scroll', scrollListener, { passive: true });
    window.addEventListener('resize', scrollListener, { passive: true });
    window.addEventListener('contentvisibilityautostatechange', onContentVisibilityChange, true);

    return () => {
      scrollListener.cancel();
      scrollTarget.removeEventListener('scroll', scrollListener);
      window.removeEventListener('resize', scrollListener);
      window.removeEventListener(
        'contentvisibilityautostatechange',
        onContentVisibilityChange,
        true,
      );
    };
  }, [scrollTarget, pageEndSectionId]);

  return itemId;
}

function isSkippedContainerContent(element: Element): boolean {
  return (
    typeof element.checkVisibility === 'function' &&
    !(element as HTMLElement).checkVisibility({ contentVisibilityAuto: true })
  );
}
