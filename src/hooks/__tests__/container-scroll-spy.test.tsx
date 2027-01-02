import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';
import { ACTIVE_SECTION_CHANGE_EVENT } from '@redocly/theme/core/hooks/use-active-section-id';

import type { RawApiDocsOptions } from '../../types/options.js';

import { globalStoreAtom } from '../../jotai/store.js';
import { activeScrollSectionAtom, redocMainContentAtom } from '../../jotai/app.js';
import { normalizeOptions } from '../../options/normalizeOptions.js';
import { useScrollSpyUrlSync } from '../useScrollSpyUrlSync.js';

type SectionSpec = { id: string; base: number; height: number };

const mountedRoots: HTMLElement[] = [];


function createOuterRoot(style?: Record<string, string>): HTMLDivElement {
  const root = document.createElement('div');
  if (style) Object.assign(root.style, style);
  document.body.appendChild(root);
  mountedRoots.push(root);
  return root;
}

function trackDimensions(
  el: HTMLElement,
  clientHeight: number,
  scrollHeight: number,
  rectTop: number,
  rectHeight: number,
): void {
  Object.defineProperty(el, 'clientHeight', {
    configurable: true,
    get: () => clientHeight,
  });
  Object.defineProperty(el, 'scrollHeight', {
    configurable: true,
    get: () => scrollHeight,
  });
  el.getBoundingClientRect = () => new DOMRect(0, rectTop, 800, rectHeight);
}

function installSections(
  parent: HTMLElement,
  specs: SectionSpec[],
  scroller: HTMLElement,
  rectTop: number,
): void {
  for (const spec of specs) {
    const el = document.createElement('div');
    el.setAttribute('data-section-id', spec.id);
    parent.appendChild(el);
    el.getBoundingClientRect = () =>
      new DOMRect(0, rectTop + spec.base - scroller.scrollTop, 800, spec.height);
  }
}

function wheelAndScroll(container: HTMLElement, scrollTop: number): void {
  act(() => {
    container.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 120 }));
    container.scrollTop = scrollTop;
    container.dispatchEvent(new Event('scroll'));
  });
}

function createSeededStore(
  optionsPatch: Partial<RawApiDocsOptions>,
  mainEl: HTMLElement | null,
) {
  const store = createStore();
  const options = normalizeOptions({
    specType: 'openapi',
    metadata: {},
    downloadUrls: [],
    ...optionsPatch,
  } as RawApiDocsOptions);
  store.set(globalStoreAtom, {
    items: [],
    store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
    options,
  });
  store.set(redocMainContentAtom, mainEl);
  return store;
}

function renderSpy(store: ReturnType<typeof createStore>) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <JotaiProvider store={store}>
      <MemoryRouter initialEntries={['/pets']}>{children}</MemoryRouter>
    </JotaiProvider>
  );
  return renderHook(() => useScrollSpyUrlSync(), { wrapper });
}

const DEFAULT_SPEC_SECTIONS: SectionSpec[] = [
  { id: '/pets', base: 0, height: 600 },
  { id: '/pets/list', base: 600, height: 1000 },
  { id: '/pets/create', base: 1600, height: 200 },
];

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('useScrollSpyUrlSync inside an outer scroll container', () => {
  const announced: Array<string | null> = [];
  const onSectionChange = (event: Event): void => {
    announced.push(event instanceof CustomEvent ? (event.detail as string | null) : null);
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    announced.length = 0;
    window.addEventListener(ACTIVE_SECTION_CHANGE_EVENT, onSectionChange);
  });

  afterEach(() => {
    cleanup();
    window.removeEventListener(ACTIVE_SECTION_CHANGE_EVENT, onSectionChange);
    for (const el of mountedRoots.splice(0)) el.remove();
    Reflect.deleteProperty(window, 'scrollY');
    Reflect.deleteProperty(document.documentElement, 'scrollHeight');
  });

  it('auto-detects the nearest scrollable ancestor and follows container scroll in atom, event and URL', async () => {
    const scroller = createOuterRoot({ overflowY: 'auto' });
    const midWrapper = document.createElement('div');
    scroller.appendChild(midWrapper);
    const main = document.createElement('main');
    midWrapper.appendChild(main);
    trackDimensions(scroller, 600, 1800, 120, 600);
    installSections(main, DEFAULT_SPEC_SECTIONS, scroller, 120);

    const store = createSeededStore({}, main);
    renderSpy(store);
    await act(async () => {});

    // Programmatic settle scroll moves sections under the reading line but still holds the deep link.
    act(() => {
      scroller.scrollTop = 400;
      scroller.dispatchEvent(new Event('scroll'));
    });
    await act(async () => {
      await delay(180);
    });
    expect(store.get(activeScrollSectionAtom)).toBeNull();
    expect(window.location.pathname).toBe('/');
    expect(announced.filter((id) => id !== null)).toEqual([]);

    // First genuine user gesture + container scroll updates menu atom, event, and URL together.
    wheelAndScroll(scroller, 550);
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/pets/list'));
    expect(window.location.pathname).toBe('/pets/list');
    expect(announced).toContain('/pets/list');
    expect(window.scrollY).toBe(0);

    // Scrolling to the bottom selects the short final block that cannot reach reading offset 150.
    wheelAndScroll(scroller, 1200);
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/pets/create'));
    expect(window.location.pathname).toBe('/pets/create');
    expect(announced).toContain('/pets/create');
    expect(announced[announced.length - 1]).toBe('/pets/create');

    // Scrolling back to the container top highlights the first section as expected.
    wheelAndScroll(scroller, 0);
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/pets'));
    expect(announced[announced.length - 1]).toBe('/pets');
  });

  it('prefers an explicit scrollContainer selector over the auto-detected ancestor', async () => {
    const outer = createOuterRoot({ overflowY: 'auto' });
    const main = document.createElement('main');
    outer.appendChild(main);
    trackDimensions(outer, 600, 1800, 0, 600);

    const modal = createOuterRoot({ overflowY: 'auto' });
    modal.id = 'modal-scroller';
    trackDimensions(modal, 600, 1800, 300, 600);
    const modalSections: SectionSpec[] = [
      { id: '/modal-a', base: 0, height: 600 },
      { id: '/modal-b', base: 600, height: 1200 },
    ];
    installSections(modal, modalSections, modal, 300);

    const store = createSeededStore({ scrollContainer: '#modal-scroller' }, main);
    renderSpy(store);
    await act(async () => {});

    wheelAndScroll(outer, 700);
    await act(async () => {
      await delay(180);
    });
    expect(store.get(activeScrollSectionAtom)).toBeNull();
    expect(window.location.pathname).toBe('/');
    expect(announced.filter((id) => id !== null)).toEqual([]);

    wheelAndScroll(modal, 550);
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/modal-b'));
    expect(window.location.pathname).toBe('/modal-b');
    expect(announced.filter((id) => id !== null)).toEqual(['/modal-b']);

    // Scrolling the auto-detected wrapper afterwards must not take over from the explicit container.
    wheelAndScroll(outer, 900);
    await act(async () => {
      await delay(180);
    });
    expect(store.get(activeScrollSectionAtom)).toBe('/modal-b');
    expect(window.location.pathname).toBe('/modal-b');
    expect(announced.filter((id) => id !== null)).toEqual(['/modal-b']);
  });

  it.each([
    ['direct element reference', (el: HTMLElement) => el],
    ['resolver function returning element', (el: HTMLElement) => () => el],
    ['CSS selector string', (el: HTMLElement) => '#' + el.id],
  ] as const)('honors explicit scrollContainer given as %s', async (_label, makeInput) => {
    const modal = createOuterRoot({ overflowY: 'auto' });
    modal.id = `explicit-box-${mountedRoots.length}`;
    trackDimensions(modal, 600, 1800, 100, 600);
    const specs: SectionSpec[] = [
      { id: '/zone-1', base: 0, height: 500 },
      { id: '/zone-2', base: 500, height: 900 },
    ];
    installSections(modal, specs, modal, 100);

    const input = (makeInput as (el: HTMLElement) => RawApiDocsOptions['scrollContainer'])(modal);
    const store = createSeededStore({ scrollContainer: input }, null);
    renderSpy(store);
    await act(async () => {});

    wheelAndScroll(modal, 480);
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/zone-2'));
    expect(window.location.pathname).toBe('/zone-2');

    cleanup();
    modal.remove();
  });

  it('falls back to window scrolling when Redoc has no scrollable ancestor', async () => {
    const main = document.createElement('main');
    document.body.appendChild(main);
    mountedRoots.push(main);

    let mockWindowScrollY = 0;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => mockWindowScrollY,
    });
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      get: () => 5000,
    });

    // window section rects: at scrollY=520 section 2 spans [80, 1080) so it straddles the 150px line.
    const specs: SectionSpec[] = [
      { id: '/pets', base: 0, height: 600 },
      { id: '/pets/list', base: 600, height: 1000 },
    ];
    const parent = document.createElement('div');
    main.appendChild(parent);
    for (const spec of specs) {
      const el = document.createElement('div');
      el.setAttribute('data-section-id', spec.id);
      parent.appendChild(el);
      el.getBoundingClientRect = () =>
        new DOMRect(0, spec.base - mockWindowScrollY, 800, spec.height);
    }

    // Window mode resolves null mainContent's ancestors (body/html skipped).
    const store = createSeededStore({}, main);
    renderSpy(store);
    await act(async () => {});

    act(() => {
      window.dispatchEvent(new Event('wheel'));
      mockWindowScrollY = 520;
      window.dispatchEvent(new Event('scroll'));
    });
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/pets/list'));
    expect(window.location.pathname).toBe('/pets/list');
  });
});

describe('container scroll-spy edge boundaries', () => {
  const nonNullAnnouncements: string[] = [];
  const recordSection = (event: Event): void => {
    if (event instanceof CustomEvent && typeof event.detail === 'string') {
      nonNullAnnouncements.push(event.detail);
    }
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    nonNullAnnouncements.length = 0;
    window.addEventListener(ACTIVE_SECTION_CHANGE_EVENT, recordSection);
  });

  afterEach(() => {
    cleanup();
    window.removeEventListener(ACTIVE_SECTION_CHANGE_EVENT, recordSection);
    for (const el of mountedRoots.splice(0)) el.remove();
    Reflect.deleteProperty(window, 'scrollY');
    Reflect.deleteProperty(document.documentElement, 'scrollHeight');
  });

  it('never selects [data-section-id] nodes outside scrollTarget when picking first, loop or reading-line sections', async () => {
    const scroller = createOuterRoot({ overflowY: 'auto' });
    const main = document.createElement('main');
    scroller.appendChild(main);
    trackDimensions(scroller, 600, 1200, 120, 600);

    // Insert host-page or another Redoc instance's sections outside the container, with ["first"] first in DOM.
    const outsideTop = document.createElement('div');
    outsideTop.setAttribute('data-section-id', '/outside-top-host');
    outsideTop.getBoundingClientRect = () =>
      new DOMRect(0, 180, 800, 120) as DOMRect; // rel 60..180 always covers 150px reading offset
    document.body.insertBefore(outsideTop, document.body.firstChild);
    mountedRoots.push(outsideTop);

    const outsideBottom = document.createElement('div');
    outsideBottom.setAttribute('data-section-id', '/outside-bottom-host');
    outsideBottom.getBoundingClientRect = () => new DOMRect(0, 180, 800, 120) as DOMRect;
    document.body.appendChild(outsideBottom);
    mountedRoots.push(outsideBottom);

    const insideSections: SectionSpec[] = [
      { id: '/inside/first', base: 0, height: 500 },
      { id: '/inside/second', base: 500, height: 700 },
      { id: '/inside/third', base: 1200, height: 800 },
    ];
    installSections(main, insideSections, scroller, 120);

    const store = createSeededStore({}, main);
    renderSpy(store);
    await act(async () => {});

    // First user gesture scroll moves container to 120px inside inner geometry; outside elements overlap
    // the reading line too, so an unscoped document query prematches outside or picks wrong first node.
    wheelAndScroll(scroller, 120);
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/inside/first'));

    // Scroll back to container top (scrollTop===0 branch picks sections[0], which must be inside).
    wheelAndScroll(scroller, 0);
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/inside/first'));

    // Second section mid-container; outside elements still sit on the 150px reading line.
    wheelAndScroll(scroller, 600);
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/inside/second'));

    expect(nonNullAnnouncements).toContain('/inside/second');
    for (const id of nonNullAnnouncements) {
      expect(id.startsWith('/inside/')).toBe(true);
    }
    expect(nonNullAnnouncements).not.toContain('/outside-top-host');
    expect(nonNullAnnouncements).not.toContain('/outside-bottom-host');
  });

  it('falls back to window scrolling when overflow-y: auto ancestors have scrollHeight <= clientHeight', async () => {
    const outer = createOuterRoot({ overflowY: 'auto' });
    const inner = document.createElement('div');
    inner.style.overflowY = 'auto';
    outer.appendChild(inner);
    const main = document.createElement('main');
    inner.appendChild(main);

    // Neither wrapper can overflow (`scrollHeight === clientHeight`), even though their CSS says `overflow-y: auto`.
    trackDimensions(inner, 600, 600, 0, 600);
    trackDimensions(outer, 900, 900, 0, 600);

    let mockWindowScrollY = 0;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => mockWindowScrollY,
    });
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      get: () => 5000,
    });

    const parent = document.createElement('div');
    main.appendChild(parent);
    const specs: SectionSpec[] = [
      { id: '/pets', base: 0, height: 600 },
      { id: '/pets/list', base: 600, height: 1000 },
    ];
    for (const spec of specs) {
      const el = document.createElement('div');
      el.setAttribute('data-section-id', spec.id);
      parent.appendChild(el);
      el.getBoundingClientRect = () =>
        new DOMRect(0, spec.base - mockWindowScrollY, 800, spec.height);
    }

    const store = createSeededStore({}, main);
    renderSpy(store);
    await act(async () => {});

    // Unrestricted height-auto overflow wrapper cannot scroll itself: window scroll must still track.
    act(() => {
      window.dispatchEvent(new Event('wheel'));
      mockWindowScrollY = 520;
      window.dispatchEvent(new Event('scroll'));
    });
    await waitFor(() => expect(store.get(activeScrollSectionAtom)).toBe('/pets/list'));
    expect(window.location.pathname).toBe('/pets/list');
  });
});
