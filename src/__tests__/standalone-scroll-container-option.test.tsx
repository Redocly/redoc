import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

import type * as BuildModule from '../adapters/build.js';
import type * as HelpersModule from '../adapters/helpers.js';
import type { RawApiDocsOptions, ScrollContainerOption } from '../types/options.js';

const { capturedChildOptions } = vi.hoisted(() => ({
  capturedChildOptions: [] as RawApiDocsOptions[],
}));

vi.mock('../adapters/build.js', async (importOriginal) => {
  const actual = await importOriginal<typeof BuildModule>();
  return { ...actual, buildItems: vi.fn(actual.buildItems) };
});

vi.mock('../adapters/helpers.js', async (importOriginal) => {
  const actual = await importOriginal<typeof HelpersModule>();
  return { ...actual, stableStringify: vi.fn(actual.stableStringify) };
});

vi.mock('../RedoclyApiDocsStandalone.js', () => ({
  RedoclyApiDocsStandalone: ({ options }: { options: RawApiDocsOptions }) => {
    capturedChildOptions.push(options);
    return null;
  },
}));

const { buildItems } = await import('../adapters/build.js');
const { stableStringify } = await import('../adapters/helpers.js');
const { RedocStandalone } = await import('../RedocStandalone.js');

const SPEC = {
  openapi: '3.1.0',
  info: { title: 'Scroll option probe', version: '1.0.0' },
  paths: {},
};

type Mode = 'none' | 'a' | 'b' | 'selector';

function Host({ mode, onLoaded }: { mode: Mode; onLoaded: () => void }) {
  const [nodeA, setNodeA] = useState<HTMLDivElement | null>(null);
  const [nodeB, setNodeB] = useState<HTMLDivElement | null>(null);
  const scrollContainer: ScrollContainerOption | undefined =
    mode === 'a'
      ? (nodeA ?? undefined)
      : mode === 'b'
        ? (nodeB ?? undefined)
        : mode === 'selector'
          ? '#named-scroller'
          : undefined;

  return (
    <div>
      <div ref={setNodeA} data-testid="scroller-a"><span>child A</span></div>
      <div ref={setNodeB} data-testid="scroller-b"><span>child B</span></div>
      <RedocStandalone spec={SPEC} options={{ scrollContainer }} onLoaded={onLoaded} />
    </div>
  );
}

describe('RedocStandalone scrollContainer option lifecycle', () => {
  afterEach(() => {
    cleanup();
    capturedChildOptions.length = 0;
    vi.clearAllMocks();
  });

  it('ignores React-mounted HTMLElements in buildOptionsKey, never rebuilds, and forwards live switches', async () => {
    const onLoaded = vi.fn();
    const { rerender } = render(<Host mode="none" onLoaded={onLoaded} />);
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));

    const elA = screen.getByTestId('scroller-a');
    const elB = screen.getByTestId('scroller-b');

    // Prove these real DOM nodes carry React Fiber keys and a naive serializer expands them:
    //   Object.keys(elA) contains `__reactFiber$...`, and stableStringify serializes hundreds of internal keys.
    expect(Object.keys(elA).some((key) => key.startsWith('__reactFiber$'))).toBe(true);
    expect(stableStringify({ scrollContainer: elA }).length).toBeGreaterThan(1000);

    const stableStringifyMock = vi.mocked(stableStringify);
    stableStringifyMock.mockClear();
    capturedChildOptions.length = 0;

    // undefined -> mounted HTMLElement A (React node holding Fiber keys).
    rerender(<Host mode="a" onLoaded={onLoaded} />);
    await act(async () => {});
    expect(stableStringifyMock.mock.calls.length).toBeGreaterThan(0);
    for (const [arg] of stableStringifyMock.mock.calls) {
      expect(arg).toBeDefined();
      expect(arg !== null && typeof arg === 'object' && (arg as Record<string, unknown>).scrollContainer).toBeUndefined();
    }
    expect(capturedChildOptions[capturedChildOptions.length - 1]?.scrollContainer).toBe(elA);
    expect(buildItems).toHaveBeenCalledTimes(1);
    expect(onLoaded).toHaveBeenCalledTimes(1);

    // Switch to a different mounted HTMLElement B (a naive Object.keys serializer saw `{}` for both).
    rerender(<Host mode="b" onLoaded={onLoaded} />);
    await act(async () => {});
    expect(capturedChildOptions[capturedChildOptions.length - 1]?.scrollContainer).toBe(elB);
    expect(stableStringifyMock.mock.calls.every(([arg]) => (arg as Record<string, unknown>).scrollContainer === undefined)).toBe(true);
    expect(buildItems).toHaveBeenCalledTimes(1);

    // Swap to string selector and back to none without rebuilding the document spec.
    rerender(<Host mode="selector" onLoaded={onLoaded} />);
    await act(async () => {});
    expect(capturedChildOptions[capturedChildOptions.length - 1]?.scrollContainer).toBe('#named-scroller');
    expect(buildItems).toHaveBeenCalledTimes(1);

    rerender(<Host mode="none" onLoaded={onLoaded} />);
    await act(async () => {});
    expect(capturedChildOptions[capturedChildOptions.length - 1]?.scrollContainer).toBeUndefined();
    expect(buildItems).toHaveBeenCalledTimes(1);
    expect(onLoaded).toHaveBeenCalledTimes(1);
  });
});
