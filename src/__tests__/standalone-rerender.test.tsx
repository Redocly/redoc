import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

import type * as BuildModule from '../adapters/build.js';
import type * as ResolveSpecModule from '../utils/resolveSpec.js';

vi.mock('../adapters/build.js', async (importOriginal) => {
  const actual = await importOriginal<typeof BuildModule>();
  return { ...actual, buildItems: vi.fn(actual.buildItems) };
});

vi.mock('../utils/resolveSpec.js', async (importOriginal) => {
  const actual = await importOriginal<typeof ResolveSpecModule>();
  return { ...actual, resolveSpec: vi.fn(actual.resolveSpec) };
});

const { buildItems } = await import('../adapters/build.js');
const { resolveSpec } = await import('../utils/resolveSpec.js');
const { RedocStandalone } = await import('../RedocStandalone.js');

const spec = {
  openapi: '3.1.0',
  info: { title: 'Rerender probe', version: '1.0.0' },
  paths: {},
};

const otherSpec = {
  openapi: '3.1.0',
  info: { title: 'Second probe', version: '1.0.0' },
  paths: {},
};

function lastBuild(): Parameters<typeof buildItems>[0] {
  const calls = vi.mocked(buildItems).mock.calls;
  return calls[calls.length - 1][0];
}

function lastBuildLayout(): unknown {
  return lastBuild().options.layout;
}

describe('RedocStandalone after mount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rebuilds with changed options content and keeps the docs on screen meanwhile', async () => {
    const onLoaded = vi.fn();
    const { rerender } = render(
      <RedocStandalone spec={spec} options={{ layout: 'three-panel' }} onLoaded={onLoaded} />,
    );
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));

    rerender(<RedocStandalone spec={spec} options={{ layout: 'stacked' }} onLoaded={onLoaded} />);
    expect(screen.getAllByText('Rerender probe').length).toBeGreaterThan(0);
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(2));

    expect(buildItems).toHaveBeenCalledTimes(2);
    expect(lastBuildLayout()).toBe('stacked');
    expect(resolveSpec).toHaveBeenCalledTimes(1);
  });

  it('does not rebuild for an equal inline options literal', async () => {
    const onLoaded = vi.fn();
    const { rerender } = render(
      <RedocStandalone spec={spec} options={{ layout: 'stacked' }} onLoaded={onLoaded} />,
    );
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));

    rerender(<RedocStandalone spec={spec} options={{ layout: 'stacked' }} onLoaded={onLoaded} />);
    await act(async () => {});

    expect(buildItems).toHaveBeenCalledTimes(1);
    expect(onLoaded).toHaveBeenCalledTimes(1);
  });

  it('calls the latest onLoaded after a rebuild', async () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(
      <RedocStandalone spec={spec} options={{ layout: 'three-panel' }} onLoaded={first} />,
    );
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1));

    rerender(<RedocStandalone spec={spec} options={{ layout: 'stacked' }} onLoaded={latest} />);
    await waitFor(() => expect(latest).toHaveBeenCalledTimes(1));

    expect(first).toHaveBeenCalledTimes(1);
  });

  it('builds only the new spec when spec and options change together', async () => {
    const onLoaded = vi.fn();
    const { rerender } = render(
      <RedocStandalone spec={spec} options={{ layout: 'three-panel' }} onLoaded={onLoaded} />,
    );
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));

    rerender(
      <RedocStandalone spec={otherSpec} options={{ layout: 'stacked' }} onLoaded={onLoaded} />,
    );
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(2));
    await act(async () => {});

    expect(buildItems).toHaveBeenCalledTimes(2);
    expect(lastBuild().document).toMatchObject({ info: { title: 'Second probe' } });
    expect(lastBuildLayout()).toBe('stacked');
    expect(onLoaded).toHaveBeenCalledTimes(2);
  });

  it('builds a new spec with the latest function options', async () => {
    const onLoaded = vi.fn();
    const firstClick = vi.fn();
    const latestClick = vi.fn();
    const { rerender } = render(
      <RedocStandalone spec={spec} options={{ onDeepLinkClick: firstClick }} onLoaded={onLoaded} />,
    );
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));

    rerender(
      <RedocStandalone
        spec={spec}
        options={{ onDeepLinkClick: latestClick }}
        onLoaded={onLoaded}
      />,
    );
    rerender(
      <RedocStandalone
        spec={otherSpec}
        options={{ onDeepLinkClick: latestClick }}
        onLoaded={onLoaded}
      />,
    );
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(2));

    expect(lastBuild().options.onDeepLinkClick).toBe(latestClick);
  });
});
