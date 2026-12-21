/**
 * @vitest-environment node
 */
import { afterEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { JSDOM } from 'jsdom';

import { RedoclyApiDocsStandalone } from '../RedoclyApiDocsStandalone.js';
import { prepareApiDocs } from '../RedocStandalone.js';
import { RedocTelemetry } from '../telemetry/RedocTelemetry.js';

const definition = {
  openapi: '3.1.0',
  info: { title: 'Emulated Page API', version: '1.0.0' },
  paths: {
    '/pets': {
      get: { summary: 'List the pets', responses: { '200': { description: 'OK' } } },
    },
  },
};

/** The server pass of a static page: post-resolution tree in a memory router. */
async function renderServerMarkup(): Promise<string> {
  const prepared = await prepareApiDocs({ spec: definition, basePath: '/' });
  return renderToString(
    createElement(
      MemoryRouter,
      null,
      createElement(RedoclyApiDocsStandalone, {
        items: prepared.items,
        store: prepared.store,
        basePath: '/',
        options: prepared.options,
        telemetryConfig: { disabled: true },
        spec: prepared.document,
      }),
    ),
  );
}

/** A page with a window of its own; the global scope stays Node's. */
function openPage(body: string): JSDOM {
  const page = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, {
    url: 'http://localhost/',
    pretendToBeVisual: true,
  });
  vi.stubGlobal('window', page.window);
  vi.stubGlobal('document', page.window.document);
  return page;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  ['a DOM emulator in Node', (): void => {}],
  [
    'jsdom-global, which copies the page Event classes to Node',
    (page: JSDOM): void => {
      vi.stubGlobal('Event', page.window.Event);
      vi.stubGlobal('CustomEvent', page.window.CustomEvent);
    },
  ],
])('keeps the server-rendered page under %s', async (_setup, copyGlobals) => {
  const markup = await renderServerMarkup();
  const page = openPage(`<redoc>${markup}</redoc>`);
  copyGlobals(page);
  const reported = vi.spyOn(RedocTelemetry.prototype, 'sendErrorMessage');
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { hydrate } = await import('../standalone.js');
  const target = page.window.document.querySelector('redoc');

  await hydrate(definition, {}, target);
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(target?.innerHTML).toBe(markup);
  expect(reported).not.toHaveBeenCalled();
  expect(warned).toHaveBeenCalledOnce();
  page.window.close();
});

it('leaves the page as is when it loads a spec URL under a DOM emulator in Node', async () => {
  const page = openPage('<redoc></redoc>');
  const reported = vi.spyOn(RedocTelemetry.prototype, 'sendErrorMessage');
  const fetched = vi.fn();
  vi.stubGlobal('fetch', fetched);
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { init } = await import('../standalone.js');
  const target = page.window.document.querySelector('redoc');

  init('http://localhost/openapi.json', {}, target);
  await new Promise((resolve) => setTimeout(resolve, 100));

  expect(target?.innerHTML).toBe('');
  expect(fetched).not.toHaveBeenCalled();
  expect(reported).not.toHaveBeenCalled();
  expect(warned).toHaveBeenCalledOnce();
  page.window.close();
});
