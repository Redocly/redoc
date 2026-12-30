import { isAbsoluteUrl } from '@redocly/openapi-core';

const prefetched = new Map<string, Set<Promise<Response>>>();

/**
 * `ref` resolved against `base` in the browser: as a URL whatever the scheme of `base`
 * (`vscode-webview:`, an app's own scheme), never as a file path. `ref` unchanged, so still
 * relative, when `base` cannot be a base URL (`blob:`, `data:`).
 */
export function resolveDefinitionRef(base: string, ref: string): string {
  if (isAbsoluteUrl(ref)) return ref;
  try {
    return new URL(ref, base).href;
  } catch {
    return ref;
  }
}

/** The URL loading `specUrl` requests: resolved against the page as the bundler resolves it. */
export function definitionRequestUrl(specUrl: string): string {
  if (typeof document === 'undefined') return specUrl;
  return resolveDefinitionRef(document.baseURI || window.location.href, specUrl);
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

/**
 * `fetch`, answered by the oldest unused prefetch of `url` when there is one. A request that gets
 * no response, a server error or a body that stops before its end is sent once more, never from a
 * prefetch.
 */
export async function fetchDefinition(url: string, init?: RequestInit): Promise<Response> {
  const prefetch = prefetched.get(url)?.values().next().value;
  const first = await downloaded(
    prefetch && take(url, prefetch) ? prefetch : fetch(url, init),
  ).catch(() => undefined);
  return !first || first.status >= 500 ? fetch(url, init) : first;
}

/** The response with its body already read, so a download that stops fails here. */
async function downloaded(request: Promise<Response>): Promise<Response> {
  const response = await request;
  const body = await response.arrayBuffer();
  return new Response(body.byteLength > 0 ? body : null, response);
}

function take(url: string, response: Promise<Response>): boolean {
  const queue = prefetched.get(url);
  if (!queue?.delete(response)) return false;
  if (queue.size === 0) prefetched.delete(url);
  return true;
}
