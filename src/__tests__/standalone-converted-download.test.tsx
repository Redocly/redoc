import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';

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
