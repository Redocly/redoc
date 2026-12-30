import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  installDeepLinkSeparatorRepair,
  isUrlSilentlyReplaced,
  reassertUrlHash,
  replaceUrlSilently,
  subscribeReassert,
  subscribeUrlHash,
  trackRouterLocation,
} from '../url-channel.js';

describe('url channel', () => {
  const disposers: (() => void)[] = [];
  const keep = (dispose: () => void): void => {
    disposers.push(dispose);
  };

  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    window.history.replaceState(null, '', '/');
  });

  it('does not notify hash subscribers of a silent replace', () => {
    const onHash = vi.fn();
    keep(subscribeUrlHash(onHash));

    replaceUrlSilently('/docs/section#field');

    expect(window.location.pathname + window.location.hash).toBe('/docs/section#field');
    expect(onHash).not.toHaveBeenCalled();
  });

  it('notifies hash subscribers that opt in to silent replaces', () => {
    const onHash = vi.fn();
    keep(subscribeUrlHash(onHash, { trackSilentReplaces: true }));

    replaceUrlSilently('/docs/section');

    expect(onHash).toHaveBeenCalledTimes(1);
  });

  it('marks the URL as silently replaced until a navigation reaches it', () => {
    const tracker = trackRouterLocation({ hash: '', key: 'a' });
    replaceUrlSilently('/docs/section#field');
    expect(isUrlSilentlyReplaced()).toBe(true);

    tracker.announce({ hash: '#field', key: 'a' });
    expect(isUrlSilentlyReplaced()).toBe(true);

    tracker.announce({ hash: '#field', key: 'b' });
    expect(isUrlSilentlyReplaced()).toBe(false);
  });

  it('does not mark a URL that the replace left as it was', () => {
    window.history.replaceState(null, '', '/docs/section#field');
    replaceUrlSilently('/docs/section#field');
    expect(isUrlSilentlyReplaced()).toBe(false);
  });

  it('keeps the history state of the entry it replaces', () => {
    window.history.replaceState({ key: 'abc', idx: 2 }, '', '/docs');

    replaceUrlSilently('/docs/section');

    expect(window.history.state).toEqual({ key: 'abc', idx: 2 });
  });

  it('keeps the URL and notifies nobody when the browser refuses the write', () => {
    const onHash = vi.fn();
    keep(subscribeUrlHash(onHash, { trackSilentReplaces: true }));

    replaceUrlSilently('https://other.example.com/docs/section');

    expect(window.location.pathname).toBe('/');
    expect(onHash).not.toHaveBeenCalled();
  });

  it('throws when the write fails for another reason', () => {
    const replaceState = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {
      throw new TypeError('broken');
    });
    try {
      expect(() => replaceUrlSilently('/docs/section')).toThrow('broken');
    } finally {
      replaceState.mockRestore();
    }
  });

  it('stops notifying a hash subscriber that unsubscribed', () => {
    const onHash = vi.fn();
    subscribeUrlHash(onHash, { trackSilentReplaces: true })();

    replaceUrlSilently('/docs/section');
    window.dispatchEvent(new HashChangeEvent('hashchange'));

    expect(onHash).not.toHaveBeenCalled();
  });

  it('calls reassert subscribers until they unsubscribe', () => {
    const onReassert = vi.fn();
    const unsubscribe = subscribeReassert(onReassert);

    reassertUrlHash();
    unsubscribe();
    reassertUrlHash();

    expect(onReassert).toHaveBeenCalledTimes(1);
  });

  it('announces a router hash change after a silent replace moved the address bar away from it', () => {
    window.history.replaceState(null, '', '/docs#field');
    const tracker = trackRouterLocation({ hash: '#field', key: 'a' });
    keep(tracker.listen());
    const onHash = vi.fn();
    keep(subscribeUrlHash(onHash));

    replaceUrlSilently('/docs/other');
    window.history.replaceState(null, '', '/docs#field');
    tracker.announce({ hash: '#field', key: 'b' });

    expect(onHash).toHaveBeenCalledTimes(1);
  });

  it('reasserts instead of notifying when a new history entry keeps the hash', () => {
    const tracker = trackRouterLocation({ hash: '#field', key: 'a' });
    keep(tracker.listen());
    const onHash = vi.fn();
    const onReassert = vi.fn();
    keep(subscribeUrlHash(onHash));
    keep(subscribeReassert(onReassert));

    tracker.announce({ hash: '#field', key: 'b' });

    expect(onHash).not.toHaveBeenCalled();
    expect(onReassert).toHaveBeenCalledTimes(1);
  });

  it('stops repairing an encoded deep-link separator once disposed', () => {
    const stop = installDeepLinkSeparatorRepair();
    window.location.hash = '#/ping%23ping/request';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(window.location.hash).toBe('#/ping#ping/request');

    stop();
    window.location.hash = '#/ping%23ping/request';
    window.dispatchEvent(new HashChangeEvent('hashchange'));

    expect(window.location.hash).toBe('#/ping%23ping/request');
  });

  it('keeps one separator repair listener until every install is disposed', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const mangleHash = (): void => {
      window.location.hash = '#/ping%23ping/request';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    };
    try {
      const stopFirst = installDeepLinkSeparatorRepair();
      const stopSecond = installDeepLinkSeparatorRepair();
      expect(add.mock.calls.filter(([type]) => type === 'hashchange')).toHaveLength(1);

      stopFirst();
      stopFirst();
      mangleHash();
      expect(window.location.hash).toBe('#/ping#ping/request');

      stopSecond();
      mangleHash();
      expect(window.location.hash).toBe('#/ping%23ping/request');
    } finally {
      add.mockRestore();
    }
  });
});
