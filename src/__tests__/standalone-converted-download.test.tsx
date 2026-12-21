import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';

vi.mock('../adapters/build.js', () => ({
  buildItems: vi.fn(async () => ({ items: [], store: {} })),
}));

vi.mock('../RedoclyApiDocsStandalone.js', () => ({
  RedoclyApiDocsStandalone: () => null,
}));

vi.mock('../utils/loadAndBundleSpec.js', () => ({
  loadAndBundleDefinition: vi.fn(async () => ({
    asyncapi: '2.6.0',
    info: { title: 'Lights', version: '1.0.0' },
    channels: { lights: { subscribe: { message: { payload: { type: 'string' } } } } },
  })),
}));

const { RedocStandalone } = await import('../RedocStandalone.js');
const { loadAndBundleDefinition } = await import('../utils/loadAndBundleSpec.js');
const { buildItems } = await import('../adapters/build.js');

function holdNextBuild() {
  let finish: () => void = () => undefined;
  let started = false;
  vi.mocked(buildItems).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        started = true;
        finish = () => resolve({ items: [], store: {} } as never);
      }),
  );
  return {
    waitStarted: () => waitFor(() => expect(started).toBe(true)),
    finish: () => act(async () => finish()),
  };
}

describe('RedocStandalone converted download', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('releases the converted download file when it unmounts', async () => {
    URL.createObjectURL ??= () => '';
    URL.revokeObjectURL ??= () => undefined;
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:converted');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const onLoaded = vi.fn();

    const { unmount } = render(
      <RedocStandalone specUrl="/specs/lights.yaml" onLoaded={onLoaded} />,
    );
    await waitFor(() => expect(onLoaded).toHaveBeenCalledWith());
    expect(revoke).not.toHaveBeenCalled();

    unmount();

    expect(revoke).toHaveBeenCalledWith('blob:converted');
  });

  it.each([
    ['spec URL', { specUrl: 'blob:https://example.com/spec' }],
    [
      'download URL',
      {
        specUrl: '/specs/pets.yaml',
        options: { downloadUrls: [{ url: 'blob:https://example.com/spec', title: 'Pets' }] },
      },
    ],
  ])('keeps a blob: %s of the page when it unmounts', async (_, props) => {
    URL.revokeObjectURL ??= () => undefined;
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.mocked(loadAndBundleDefinition).mockResolvedValueOnce({
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {},
    });
    const onLoaded = vi.fn();

    const { unmount } = render(<RedocStandalone {...props} onLoaded={onLoaded} />);
    await waitFor(() => expect(onLoaded).toHaveBeenCalledWith());
    unmount();

    expect(revoke).not.toHaveBeenCalled();
  });

  it('keeps a blob: download URL of the page when it unmounts during the build', async () => {
    URL.revokeObjectURL ??= () => undefined;
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.mocked(loadAndBundleDefinition).mockResolvedValueOnce({
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {},
    });
    const held = holdNextBuild();

    const { unmount } = render(
      <RedocStandalone
        specUrl="/specs/pets.yaml"
        options={{ downloadUrls: [{ url: 'blob:https://example.com/spec', title: 'Pets' }] }}
      />,
    );
    await held.waitStarted();
    unmount();
    await held.finish();

    expect(revoke).not.toHaveBeenCalled();
  });

  it('releases the converted download file of a build that finishes after unmount', async () => {
    URL.createObjectURL ??= () => '';
    URL.revokeObjectURL ??= () => undefined;
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:converted');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const held = holdNextBuild();

    const { unmount } = render(<RedocStandalone specUrl="/specs/lights.yaml" />);
    await held.waitStarted();
    unmount();
    await held.finish();

    expect(revoke).toHaveBeenCalledWith('blob:converted');
  });

  it('keeps the shown download file until the rebuilt page replaces it', async () => {
    URL.createObjectURL ??= () => '';
    URL.revokeObjectURL ??= () => undefined;
    vi.spyOn(URL, 'createObjectURL')
      .mockReturnValueOnce('blob:first')
      .mockReturnValueOnce('blob:second');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const onLoaded = vi.fn();

    const { rerender } = render(
      <RedocStandalone
        specUrl="/specs/lights.yaml"
        options={{ layout: 'three-panel' }}
        onLoaded={onLoaded}
      />,
    );
    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(1));

    rerender(
      <RedocStandalone
        specUrl="/specs/lights.yaml"
        options={{ layout: 'stacked' }}
        onLoaded={onLoaded}
      />,
    );
    expect(revoke).not.toHaveBeenCalled();

    await waitFor(() => expect(onLoaded).toHaveBeenCalledTimes(2));
    expect(revoke).toHaveBeenCalledWith('blob:first');
    expect(revoke).not.toHaveBeenCalledWith('blob:second');
  });
});
