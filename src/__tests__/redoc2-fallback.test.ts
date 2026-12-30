import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import * as redoc from '../standalone.js';

type Callback = (error?: Error) => void;
type Redoc2 = {
  init: (spec: unknown, options: object, element: Element | undefined, callback: Callback) => void;
};

const FALLBACK = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../scripts/redoc2-fallback.js'),
  'utf8',
);

let container: HTMLElement;
const mountedRoots: ReturnType<typeof redoc.init>[] = [];

/** Runs the script as a page does, and keeps the roots that it mounts for the cleanup. */
function loadRedoc2(): Redoc2 {
  const init: typeof redoc.init = (...args) => {
    const root = redoc.init(...args);
    mountedRoots.push(root);
    return root;
  };
  new Function('Redoc', FALLBACK).call(window, { ...redoc, init });
  return (window as unknown as { Redoc: Redoc2 }).Redoc;
}

/** Calls `Redoc.init()` as a Redoc 2 page does; resolves with what the callback got and saw. */
function initRedoc2(spec: unknown) {
  const { init } = loadRedoc2();
  return new Promise<{ error?: Error; html: string }>((done) => {
    init(spec, { disableTelemetry: true }, container, (error) =>
      done({ error, html: container.innerHTML }),
    );
  });
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  container = document.body.appendChild(document.createElement('div'));
});

afterEach(async () => {
  for (const root of mountedRoots.splice(0)) root.unmount();
  // Timers of the unmounted docs must fire while jsdom still exists, or they crash the run.
  await new Promise((done) => setTimeout(done, 20));
  container.remove();
  Reflect.deleteProperty(window, 'Redoc');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('calls the Redoc 2 callback after the docs render', async () => {
  const { error, html } = await initRedoc2({
    openapi: '3.1.0',
    info: { title: 'Redocly Cafe', version: '1.0.0' },
    paths: {},
  });

  expect(error).toBeUndefined();
  expect(html).toContain('Redocly Cafe');
});

it('calls the Redoc 2 callback with the load error', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
  );

  const { error } = await initRedoc2('https://api.test/cafe.yaml');

  expect(error?.message).toContain('Request failed with status 404');
});

it('does not take a <main> of the page for the docs', async () => {
  container.innerHTML = '<main>Page content</main>';

  const result = initRedoc2({
    openapi: '3.1.0',
    info: { title: 'Redocly Cafe', version: '1.0.0' },
    paths: {},
  });
  // The page changes the container after `init()` and before the first render.
  for (let i = 0; i < 5; i++) await Promise.resolve();
  container.append('More page content');

  expect((await result).html).toContain('Redocly Cafe');
});

it('calls the callback of a page that adds the <redoc> tag after the script', async () => {
  const { init } = loadRedoc2();
  const tag = container.appendChild(document.createElement('redoc'));

  const result = await new Promise<{ error?: Error; html: string }>((done) => {
    init(
      { openapi: '3.1.0', info: { title: 'Redocly Cafe', version: '1.0.0' }, paths: {} },
      { disableTelemetry: true },
      undefined,
      (error) => done({ error, html: tag.innerHTML }),
    );
  });

  expect(result.error).toBeUndefined();
  expect(result.html).toContain('Redocly Cafe');
});
