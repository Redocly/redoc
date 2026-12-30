import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';

import { LazySection, markSectionRendered } from '../LazySection.js';

type ObserverStub = {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  observed: Element[];
};

let observers: ObserverStub[] = [];

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly stub: ObserverStub;

      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.stub = { callback, options, observed: [] };
        observers.push(this.stub);
      }

      observe(el: Element): void {
        this.stub.observed.push(el);
      }

      disconnect(): void {}
      unobserve(): void {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function intersect(): void {
  act(() => {
    for (const { callback } of observers) {
      callback(
        [{ isIntersecting: true }] as IntersectionObserverEntry[],
        {} as IntersectionObserver,
      );
    }
  });
}

function report(placeholder: Element | null, isIntersecting: boolean): void {
  act(() => {
    for (const { callback, observed } of observers) {
      if (placeholder && observed.includes(placeholder)) {
        callback([{ isIntersecting }] as IntersectionObserverEntry[], {} as IntersectionObserver);
      }
    }
  });
}

function scrollBy(px: number, intervalMs: number, times: number): void {
  for (let i = 0; i < times; i++) {
    vi.advanceTimersByTime(intervalMs);
    window.scrollY += px;
    window.dispatchEvent(new Event('scroll'));
  }
}

function Body({ text }: { content?: unknown; text: string }) {
  return <p>{text}</p>;
}

describe('LazySection', () => {
  it('renders a placeholder carrying the section id until it scrolls into view', () => {
    const { container } = render(
      <LazySection sectionId="lazy-placeholder">
        <Body text="Section body" />
      </LazySection>,
    );

    expect(container.querySelector('[data-section-id="lazy-placeholder"]')).not.toBeNull();
    expect(screen.queryByText('Section body')).not.toBeInTheDocument();
  });

  it('mounts the children when the observer reports an intersection', () => {
    render(
      <LazySection sectionId="lazy-observed">
        <Body text="Section body" />
      </LazySection>,
    );

    intersect();

    expect(screen.getByText('Section body')).toBeInTheDocument();
  });

  it('mounts eagerly without waiting for the observer', () => {
    render(
      <LazySection sectionId="lazy-eager" eager>
        <Body text="Section body" />
      </LazySection>,
    );

    expect(screen.getByText('Section body')).toBeInTheDocument();
  });

  it('mounts without a placeholder once the section was marked as rendered', () => {
    markSectionRendered('lazy-marked');
    const { container } = render(
      <LazySection sectionId="lazy-marked">
        <Body text="Section body" />
      </LazySection>,
    );

    expect(screen.getByText('Section body')).toBeInTheDocument();
    expect(container.querySelector('[data-section-id="lazy-marked"]')).toBeNull();
  });

  it('updates the DOM when the content carried by the children changes', () => {
    const { rerender } = render(
      <LazySection sectionId="lazy-content" eager>
        <Body content="v1" text="first" />
      </LazySection>,
    );

    rerender(
      <LazySection sectionId="lazy-content" eager>
        <Body content="v2" text="second" />
      </LazySection>,
    );

    expect(screen.getByText('second')).toBeInTheDocument();
  });

  it('keeps the DOM when only the JSX changes and the content stays the same', () => {
    const { rerender } = render(
      <LazySection sectionId="lazy-same" eager>
        <Body content="v1" text="first" />
      </LazySection>,
    );

    rerender(
      <LazySection sectionId="lazy-same" eager>
        <Body content="v1" text="second" />
      </LazySection>,
    );

    expect(screen.getByText('first')).toBeInTheDocument();
    expect(screen.queryByText('second')).not.toBeInTheDocument();
  });

  describe('scroll speed', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      scrollBy(0, 1000, 1);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('mounts a section right away while the page scrolls at reading speed', () => {
      const { container } = render(
        <LazySection sectionId="lazy-slow">
          <Body text="Section body" />
        </LazySection>,
      );

      scrollBy(300, 100, 3);
      report(container.querySelector('[data-section-id="lazy-slow"]'), true);

      expect(screen.getByText('Section body')).toBeInTheDocument();
    });

    it('skips sections passed during a fast scroll of a container', () => {
      const { container } = render(
        <div data-testid="scroller">
          <LazySection sectionId="lazy-nested">
            <Body text="Section body" />
          </LazySection>
        </div>,
      );
      const scroller = screen.getByTestId('scroller');

      for (let i = 0; i < 3; i++) {
        vi.advanceTimersByTime(16);
        scroller.scrollTop += 500;
        scroller.dispatchEvent(new Event('scroll'));
      }
      report(container.querySelector('[data-section-id="lazy-nested"]'), true);

      expect(screen.queryByText('Section body')).not.toBeInTheDocument();
    });

    it('skips sections passed during a fast scroll and mounts the one where the scroll stops', () => {
      const { container } = render(
        <>
          <LazySection sectionId="lazy-passed">
            <Body text="Passed body" />
          </LazySection>
          <LazySection sectionId="lazy-landed">
            <Body text="Landed body" />
          </LazySection>
        </>,
      );
      const passed = container.querySelector('[data-section-id="lazy-passed"]');
      const landed = container.querySelector('[data-section-id="lazy-landed"]');

      scrollBy(500, 16, 3);
      report(passed, true);
      scrollBy(500, 16, 3);
      report(passed, false);
      report(landed, true);
      scrollBy(500, 16, 3);

      expect(screen.queryByText('Landed body')).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(500);
      });

      expect(screen.getByText('Landed body')).toBeInTheDocument();
      expect(screen.queryByText('Passed body')).not.toBeInTheDocument();
    });
  });

  it.each([
    { supported: true, option: 'scrollMargin' },
    { supported: false, option: 'rootMargin' },
  ])(
    'sets only $option when scrollMargin support is $supported, so margins do not add up',
    ({ supported, option }) => {
      if (supported) {
        Object.defineProperty(IntersectionObserver.prototype, 'scrollMargin', { value: '' });
      }

      render(
        <LazySection sectionId={`lazy-margin-${option}`}>
          <Body text="Section body" />
        </LazySection>,
      );

      expect(observers.map(({ options }) => Object.keys(options ?? {}))).toEqual([[option]]);
    },
  );

  describe('far from the viewport', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      scrollBy(0, 1000, 1);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    function renderMounted(sectionId: string) {
      const view = render(
        <LazySection sectionId={sectionId}>
          <Body text="Section body" />
        </LazySection>,
      );
      report(view.container.querySelector(`[data-section-id="${sectionId}"]`), true);
      const section = screen.getByText('Section body').parentElement;
      vi.spyOn(section as HTMLElement, 'getBoundingClientRect').mockReturnValue({
        height: 640,
      } as DOMRect);
      return { ...view, section };
    }

    it('unmounts a section that stays far away and keeps its height for the placeholder', () => {
      const { container, section } = renderMounted('lazy-far');

      report(section, false);
      act(() => {
        vi.advanceTimersByTime(2000);
      });

      expect(screen.queryByText('Section body')).not.toBeInTheDocument();
      const placeholder = container.querySelector('[data-section-id="lazy-far"]') as HTMLElement;
      expect(placeholder.style.getPropertyValue('--lazy-section-min-height')).toBe('640px');

      report(placeholder, true);

      expect(screen.getByText('Section body')).toBeInTheDocument();
    });

    it('keeps a section mounted when it comes back before the unmount delay', () => {
      const { section } = renderMounted('lazy-back');

      report(section, false);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      report(section, true);
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(screen.getByText('Section body')).toBeInTheDocument();
    });

    it('keeps a section mounted once the reader interacted with it', () => {
      const { section } = renderMounted('lazy-touched');

      act(() => {
        section?.dispatchEvent(new Event('click', { bubbles: true }));
      });
      report(section, false);
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(screen.getByText('Section body')).toBeInTheDocument();
    });

    it('unmounts a section that was only touched to scroll the page', () => {
      const { section } = renderMounted('lazy-swiped');

      act(() => {
        section?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        section?.dispatchEvent(new Event('pointercancel', { bubbles: true }));
      });
      report(section, false);
      act(() => {
        vi.advanceTimersByTime(2000);
      });

      expect(screen.queryByText('Section body')).not.toBeInTheDocument();
    });

    function renderUnmounted(sectionId: string) {
      const view = renderMounted(sectionId);
      report(view.section, false);
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      return view.container.querySelector(`[data-section-id="${sectionId}"]`);
    }

    it('mounts a section the reader has already seen even during a fast scroll', () => {
      const placeholder = renderUnmounted('lazy-seen');

      scrollBy(500, 16, 3);
      report(placeholder, true);

      expect(screen.getByText('Section body')).toBeInTheDocument();
    });

    it('reserves the measured height when a section mounts again, so the page does not jump', () => {
      report(renderUnmounted('lazy-again'), true);

      const section = screen.getByText('Section body').parentElement;
      expect(section?.style.getPropertyValue('--lazy-section-min-height')).toBe('640px');
    });

    it('keeps a section mounted while the page hides it', () => {
      const { section } = renderMounted('lazy-hidden');
      vi.spyOn(section as HTMLElement, 'getBoundingClientRect').mockReturnValue({
        height: 0,
      } as DOMRect);

      report(section, false);
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(screen.getByText('Section body')).toBeInTheDocument();
    });

    it('never unmounts an eager section', () => {
      render(
        <LazySection sectionId="lazy-eager-far" eager>
          <Body text="Section body" />
        </LazySection>,
      );

      report(screen.getByText('Section body').parentElement, false);
      act(() => {
        vi.advanceTimersByTime(5000);
      });

      expect(screen.getByText('Section body')).toBeInTheDocument();
    });
  });
});
