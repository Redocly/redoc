import { BaseResolver } from '@redocly/openapi-core';

const prefetched = new Map<string, Set<Promise<Response>>>();

const BUNDLER_URL_BASE = /^(https?|file):/i;

/** The URL loading `specUrl` requests: resolved against the page as the bundler resolves it. */
export function definitionRequestUrl(specUrl: string): string {
  if (typeof document === 'undefined') return specUrl;
  const base = document.baseURI || window.location.href;
  // The bundler treats only http, https and file bases as URLs; any other scheme is a page URL.
  if (!BUNDLER_URL_BASE.test(base)) return new URL(specUrl, base).href;
  return new BaseResolver().resolveExternalRef(base, specUrl);
}

/**
 * Sends the request that loading `specUrl` sends; each prefetch answers one later load of the
 * same URL, oldest first. The returned function drops the prefetch and cancels its body when no
 * load has used it.
 */
export function prefetchDefinition(specUrl: string): () => void {
  const url = definitionRequestUrl(specUrl);
  const response = fetch(url, { headers: {} });
  response.catch(() => {});
  prefetched.set(url, (prefetched.get(url) ?? new Set()).add(response));
  return () => {
    if (take(url, response)) response.then((unused) => unused.body?.cancel()).catch(() => {});
  };
}

/** `fetch`, answered by the oldest unused prefetch of `url` when there is one. */
export function fetchDefinition(url: string, init?: RequestInit): Promise<Response> {
  const response = prefetched.get(url)?.values().next().value;
  return response && take(url, response) ? response : fetch(url, init);
}

function take(url: string, response: Promise<Response>): boolean {
  const queue = prefetched.get(url);
  if (!queue?.delete(response)) return false;
  if (queue.size === 0) prefetched.delete(url);
  return true;
}
