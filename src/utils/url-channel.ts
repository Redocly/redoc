import { decodeDeepLinkSeparator, deepLinkHash } from './deepLinkHash.js';

/**
 * The only module that writes the URL outside the router or dispatches URL events. A write
 * that bypasses the router goes through `replaceUrlSilently`, so the router tracker re-syncs
 * and hash subscribers keep their state unless they opt in.
 */

const URL_REPLACE_EVENT = 'redocly:urlreplace';

const HASH_EVENTS = ['hashchange', 'popstate'] as const;
const HASH_AND_SILENT_REPLACE_EVENTS = [...HASH_EVENTS, URL_REPLACE_EVENT] as const;

let silentUrl: string | undefined;

/** Whether `replaceUrlSilently` changed the URL to the current one and no navigation has reached it
 *  since. */
export function isUrlSilentlyReplaced(): boolean {
  return window.location.href === silentUrl;
}

/** Replaces the URL and keeps `history.state` (the router's `key` and `idx`). Fires no router
 *  or native event: only the router tracker and `trackSilentReplaces` subscribers hear it.
 *  Does nothing when the browser refuses the URL, as it does for every URL on a page opened with
 *  credentials (`https://user:password@host/`). */
export function replaceUrlSilently(url: string): void {
  const previousUrl = window.location.href;
  try {
    window.history.replaceState(window.history.state, '', url);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'SecurityError') return;
    throw error;
  }
  if (window.location.href !== previousUrl) silentUrl = window.location.href;
  window.dispatchEvent(new Event(URL_REPLACE_EVENT));
}

/** Calls `callback` when the URL hash may have changed: native `hashchange` and `popstate`,
 *  the router tracker's announcements, and with `trackSilentReplaces` also `replaceUrlSilently`.
 *  Returns the unsubscribe function; on the server it subscribes to nothing. */
export function subscribeUrlHash(
  callback: () => void,
  options?: { trackSilentReplaces?: boolean },
): () => void {
  if (typeof window === 'undefined') return () => {};
  const events = options?.trackSilentReplaces ? HASH_AND_SILENT_REPLACE_EVENTS : HASH_EVENTS;
  for (const event of events) window.addEventListener(event, callback);
  return () => {
    for (const event of events) window.removeEventListener(event, callback);
  };
}

let reassertCount = 0;
const reassertListeners = new Set<() => void>();

/** Asks deep-link consumers to land on the current hash again, although it did not change. */
export function reassertUrlHash(): void {
  reassertCount += 1;
  for (const listener of reassertListeners) listener();
}

/** Calls `callback` on each `reassertUrlHash`. Returns the unsubscribe function. */
export function subscribeReassert(callback: () => void): () => void {
  reassertListeners.add(callback);
  return () => {
    reassertListeners.delete(callback);
  };
}

/** Grows by one on each `reassertUrlHash`; never resets. */
export function getReassertCount(): number {
  return reassertCount;
}

export type RouterLocation = { hash: string; key: string };

export type RouterLocationTracker = {
  /** Listens to the browser and to silent replaces. Returns the function that stops it. */
  listen(): () => void;
  /** Called with each location the router commits. Notifies hash subscribers when the hash
   *  differs from the one in the address bar the tracker saw last, and reasserts it when a
   *  new history entry keeps the same hash. */
  announce(location: RouterLocation): void;
};

/** Router navigations (`pushState`) fire no `hashchange`; one tracker per router announces them.
 *  Creating it touches no browser API, so it can run during a server render. */
export function trackRouterLocation(initial: RouterLocation): RouterLocationTracker {
  let lastHash = initial.hash;
  let lastKey = initial.key;
  let announcing = false;

  const syncHash = (): void => {
    lastHash = deepLinkHash(window.location.hash);
  };
  // A `hashchange` with the hash unchanged is synthetic: a host re-landing on the current URL.
  const onHashChange = (): void => {
    const hash = deepLinkHash(window.location.hash);
    if (!announcing && hash && hash === lastHash) reassertUrlHash();
    lastHash = hash;
  };

  return {
    listen() {
      if (typeof window === 'undefined') return () => {};
      window.addEventListener('hashchange', onHashChange);
      window.addEventListener('popstate', syncHash);
      window.addEventListener(URL_REPLACE_EVENT, syncHash);
      return () => {
        silentUrl = undefined;
        window.removeEventListener('hashchange', onHashChange);
        window.removeEventListener('popstate', syncHash);
        window.removeEventListener(URL_REPLACE_EVENT, syncHash);
      };
    },
    announce(location) {
      if (typeof window === 'undefined') return;
      const isSameEntry = location.key === lastKey;
      lastKey = location.key;
      if (!isSameEntry) silentUrl = undefined;

      if (location.hash !== lastHash) {
        lastHash = location.hash;
        announcing = true;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        announcing = false;
        return;
      }

      if (!isSameEntry && location.hash) reassertUrlHash();
    },
  };
}

function repairDeepLinkSeparator(): void {
  const canonical = decodeDeepLinkSeparator(window.location.hash);
  if (canonical !== window.location.hash) {
    window.location.replace(new URL(canonical, window.location.href).href);
  }
}

let separatorRepairInstalls = 0;

/** Under a hash router, puts back the deep-link `#` that was percent-encoded in transit
 *  (`#/route%23deep-link`), now and on every later `hashchange`. The page holds one listener
 *  however many roots install it; it stops when every returned function has been called. */
export function installDeepLinkSeparatorRepair(): () => void {
  repairDeepLinkSeparator();
  separatorRepairInstalls += 1;
  if (separatorRepairInstalls === 1) {
    window.addEventListener('hashchange', repairDeepLinkSeparator);
  }
  let installed = true;
  return () => {
    if (!installed) return;
    installed = false;
    separatorRepairInstalls -= 1;
    if (separatorRepairInstalls === 0) {
      window.removeEventListener('hashchange', repairDeepLinkSeparator);
    }
  };
}
