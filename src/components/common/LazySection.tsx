import { isValidElement, memo, startTransition, useEffect, useRef, useState } from 'react';
import { styled } from 'styled-components';

import type { ReactElement, ReactNode } from 'react';

import { SECTION_ATTR } from '../../constants/openapi.js';
import { useManualScrollAnchor } from '../../hooks/useManualScrollAnchor.js';
import { ErrorBoundary } from '../ErrorBoundary.js';

type LazySectionProps = {
  /** `data-section-id` placed on the placeholder (used for URL → element lookup
   *  while the section is still cold). Once mounted, the inner content owns
   *  its own `data-section-id`. */
  sectionId: string;
  /** Render the real content immediately, skipping the placeholder/observer step. */
  eager?: boolean;
  children: ReactNode;
};

const renderedSections = new Set<string>();

export function markSectionRendered(sectionId: string): void {
  renderedSections.add(sectionId);
}

// Only pre-mount sections below the viewport ("top right bottom left").
const PRELOAD_MARGIN = '0px 0px 300px 0px';
const REMOUNT_MARGIN = '300px 0px';
const UNMOUNT_MARGIN = '400% 0px';
const UNMOUNT_DELAY_MS = 2000;
const PLACEHOLDER_HEIGHT_PX = 100;
const FAST_SCROLL_MS_PER_VIEWPORT = 150;
const FAST_SCROLL_RECHECK_MS = 150;

type ScrollState = { top: number; time: number; speedPxPerMs: number };

const scrollStates = new WeakMap<Node, ScrollState>();
let isTrackingScroll = false;

function trackScrollSpeed(): void {
  if (isTrackingScroll) return;
  isTrackingScroll = true;
  window.addEventListener(
    'scroll',
    ({ target }) => {
      const scroller = target instanceof Element ? target : document;
      const top = target instanceof Element ? target.scrollTop : window.scrollY;
      const time = performance.now();
      const previous = scrollStates.get(scroller) ?? { top, time };
      const speedPxPerMs = Math.abs(top - previous.top) / Math.max(time - previous.time, 1);
      scrollStates.set(scroller, { top, time, speedPxPerMs });
    },
    { passive: true, capture: true },
  );
}

function isScrollingFast(el: Element): boolean {
  for (let node = el.parentNode; node; node = node.parentNode) {
    const state = scrollStates.get(node);
    const viewportHeight = node instanceof Element ? node.clientHeight : window.innerHeight;
    if (
      state &&
      performance.now() - state.time < FAST_SCROLL_RECHECK_MS &&
      state.speedPxPerMs * FAST_SCROLL_MS_PER_VIEWPORT > viewportHeight
    ) {
      return true;
    }
  }
  return false;
}

function observerMargin(margin: string): IntersectionObserverInit {
  return 'scrollMargin' in IntersectionObserver.prototype
    ? { scrollMargin: margin }
    : { rootMargin: margin };
}

function LazySectionComponent({
  sectionId,
  eager = false,
  children,
}: LazySectionProps): ReactElement {
  const [mounted, setMounted] = useState<boolean>(() => eager || renderedSections.has(sectionId));
  if (eager && !mounted) {
    setMounted(true);
  }

  const [unmountedHeightPx, setUnmountedHeightPx] = useState<number | undefined>(undefined);
  const placeholderRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const touchedRef = useRef(false);
  const markTouched = () => {
    touchedRef.current = true;
  };

  useManualScrollAnchor({
    ref: containerRef,
    mounted,
    placeholderHeight: unmountedHeightPx ?? PLACEHOLDER_HEIGHT_PX,
  });

  useEffect(() => {
    if (mounted) {
      renderedSections.add(sectionId);
    }
  }, [mounted, sectionId]);

  useEffect(() => {
    if (mounted) return;
    const el = placeholderRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    trackScrollSpeed();
    const wasUnmounted = unmountedHeightPx !== undefined;
    const margin = wasUnmounted ? REMOUNT_MARGIN : PRELOAD_MARGIN;
    let recheck: ReturnType<typeof setTimeout> | undefined;
    const mountUnlessScrollingFast = () => {
      recheck = undefined;
      if (wasUnmounted) {
        setMounted(true);
        return;
      }
      if (isScrollingFast(el)) {
        recheck = setTimeout(mountUnlessScrollingFast, FAST_SCROLL_RECHECK_MS);
        return;
      }
      observer.disconnect();
      startTransition(() => setMounted(true));
    };
    const observer = new IntersectionObserver((entries) => {
      clearTimeout(recheck);
      recheck = undefined;
      if (entries.at(-1)?.isIntersecting) mountUnlessScrollingFast();
    }, observerMargin(margin));
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(recheck);
    };
  }, [mounted, sectionId, unmountedHeightPx]);

  useEffect(() => {
    if (!mounted || eager) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    trackScrollSpeed();
    let pending: ReturnType<typeof setTimeout> | undefined;
    const unmountUnlessBusy = () => {
      pending = undefined;
      if (touchedRef.current) return;
      if (isScrollingFast(el)) {
        pending = setTimeout(unmountUnlessBusy, FAST_SCROLL_RECHECK_MS);
        return;
      }
      const { height } = el.getBoundingClientRect();
      if (height === 0) return;
      renderedSections.delete(sectionId);
      setUnmountedHeightPx(height);
      setMounted(false);
    };
    const observer = new IntersectionObserver((entries) => {
      clearTimeout(pending);
      pending = undefined;
      if (!entries.at(-1)?.isIntersecting) {
        pending = setTimeout(unmountUnlessBusy, UNMOUNT_DELAY_MS);
      }
    }, observerMargin(UNMOUNT_MARGIN));
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(pending);
    };
  }, [mounted, eager, sectionId]);

  const heightStyle =
    unmountedHeightPx === undefined
      ? undefined
      : { '--lazy-section-min-height': `${unmountedHeightPx}px` };

  if (mounted) {
    return (
      <SectionContainer
        ref={containerRef}
        style={heightStyle}
        onClickCapture={markTouched}
        onKeyDownCapture={markTouched}
        onFocusCapture={markTouched}
      >
        <ErrorBoundary scope="section">{children}</ErrorBoundary>
      </SectionContainer>
    );
  } else {
    return (
      <Placeholder ref={placeholderRef} style={heightStyle} {...{ [SECTION_ATTR]: sectionId }} />
    );
  }
}

// `children` is fresh JSX every render, so compare the `content` it carries
// instead — stable across navigation, but changes on an in-place data update
// (hot-reload), which a `sectionId`/`eager`-only check would miss, leaving
// stale content mounted.
export const LazySection = memo(LazySectionComponent, (prev, next) => {
  return (
    prev.sectionId === next.sectionId &&
    prev.eager === next.eager &&
    getRenderedContent(prev.children) === getRenderedContent(next.children)
  );
});

function getRenderedContent(children: ReactNode): unknown {
  return isValidElement(children) ? (children.props as { content?: unknown }).content : children;
}

const Placeholder = styled.div`
  min-height: var(--lazy-section-min-height, ${PLACEHOLDER_HEIGHT_PX}px);
  contain-intrinsic-height: var(--lazy-section-min-height, ${PLACEHOLDER_HEIGHT_PX}px);
  content-visibility: auto;
`;

const SectionContainer = styled.div`
  width: 100%;
  content-visibility: auto;
  contain-intrinsic-height: auto var(--lazy-section-min-height, ${PLACEHOLDER_HEIGHT_PX}px);
`;
