import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { Provider, createStore } from 'jotai';
import { render, waitFor } from '@testing-library/react';

import { RedoclyApiDocsStandalone } from '../RedoclyApiDocsStandalone.js';
import { prepareApiDocs } from '../RedocStandalone.js';
import { hydrate } from '../standalone.js';

Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});

// init()/hydrate() mount real roots outside RTL's render, so updates are awaited with waitFor, not act.
const actEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
let previousActEnv: boolean | undefined;

beforeAll(() => {
  previousActEnv = actEnv.IS_REACT_ACT_ENVIRONMENT;
  actEnv.IS_REACT_ACT_ENVIRONMENT = false;
});

afterAll(() => {
  actEnv.IS_REACT_ACT_ENVIRONMENT = previousActEnv;
});

const definition = {
  openapi: '3.1.0',
  info: { title: 'Hydrate Probe API', version: '1.0.0' },
  paths: {
    '/things': {
      get: {
        operationId: 'listThings',
        summary: 'List the things',
        responses: { '200': { description: 'OK' } },
      },
    },
  },
};

/** The server pass the CLI static page performs: post-resolution tree in a memory router. */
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

describe('prepareApiDocs()', () => {
  it('builds the same items for an unnormalized basePath', async () => {
    const raw = await prepareApiDocs({ spec: definition, basePath: 'docs/' });
    const normalized = await prepareApiDocs({ spec: definition, basePath: '/docs' });
    expect(raw.items).toEqual(normalized.items);
  });
});

describe('under a host jotai Provider', () => {
  it('renders the docs from its own store and leaves the host store untouched', async () => {
    const prepared = await prepareApiDocs({ spec: definition, basePath: '/' });
    const hostStore = createStore();
    const hostSet = vi.spyOn(hostStore, 'set');
    const hostSub = vi.spyOn(hostStore, 'sub');

    const { container, unmount } = render(
      createElement(
        Provider,
        { store: hostStore },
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
      ),
    );

    await waitFor(() => expect(container.textContent).toContain('List the things'));
    expect(container.textContent).toContain('Hydrate Probe API');
    expect(hostSet).not.toHaveBeenCalled();
    expect(hostSub).not.toHaveBeenCalled();
    unmount();
  });
});

describe('standalone hydrate()', { timeout: 15_000 }, () => {
  let host: HTMLElement;
  const sidebarHrefs = (): string[] =>
    Array.from(host.querySelectorAll('.menu-content a[href]'), (a) => a.getAttribute('href') ?? '');
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    host = document.createElement('redoc');
    document.body.appendChild(host);
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    consoleError.mockRestore();
    host.remove();
    // The published theme's useActiveSectionId leaves a 10ms initial-scan timer
    // running; let it fire while jsdom still exists or it crashes the run.
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  it('adopts server-rendered markup instead of replacing it', async () => {
    host.innerHTML = await renderServerMarkup();

    const serverNode = host.querySelector('.menu-content');
    expect(serverNode).not.toBeNull();

    // `history` on both sides keeps hrefs identical — no mismatch recovery
    await hydrate(definition, { router: 'history', disableTelemetry: true }, host);

    await waitFor(() => expect(host.textContent).toContain('List the things'));
    await waitFor(() => expect(host.textContent).toContain('Hydrate Probe API'));

    expect(host.contains(serverNode)).toBe(true);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'writes hash links over the server-rendered sidebar hrefs (deep link: %s)',
    async (deepLink) => {
      host.innerHTML = await renderServerMarkup();
      const operationHref = sidebarHrefs().find((href) => href.endsWith('listthings'));
      expect(operationHref).toMatch(/^\//);
      if (deepLink) window.history.replaceState(null, '', `/#${operationHref}`);

      await hydrate(definition, { disableTelemetry: true }, host);

      // a deep link waits for React to regenerate the mismatched region
      await waitFor(() => expect(sidebarHrefs()).toContain(`#${operationHref}`), { timeout: 5000 });
      expect(sidebarHrefs().filter((href) => href.startsWith('/'))).toEqual([]);
      expect(consoleError).not.toHaveBeenCalled();
      window.history.replaceState(null, '', '/');
    },
  );

  it('redirects a legacy #section sub-heading fragment during hydration under HashRouterAfterHydration', async () => {
    const specWithSection = {
      ...definition,
      info: { ...definition.info, description: '# Overview\n\nWelcome.' },
    };
    const prepared = await prepareApiDocs({ spec: specWithSection, basePath: '/' });
    host.innerHTML = renderToString(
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

    try {
      window.history.replaceState(null, '', '/#section/overview/sub');
      await hydrate(specWithSection, { disableTelemetry: true }, host);
      await waitFor(
        () => {
          expect(window.location.hash).toBe('#/section/overview#section/overview/sub');
          expect(host.textContent).toContain('Welcome.');
        },
        { timeout: 5000 },
      );
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('restores a deep-link separator that was percent-encoded in transit', async () => {
    try {
      window.history.replaceState(null, '', '/#/things%23listthings');
      await hydrate(definition, { disableTelemetry: true }, host);

      expect(window.location.hash).toBe('#/things#listthings');
      await waitFor(() => expect(host.textContent).toContain('List the things'));
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('client-renders into an empty element when no server markup exists', async () => {
    await hydrate(definition, { router: 'history', disableTelemetry: true }, host);
    await waitFor(() => expect(host.textContent).toContain('List the things'));
  });

  it('rejects with the same directed error as init when no element exists', async () => {
    await expect(hydrate(definition, {}, null)).rejects.toThrow(
      '"element" argument is not provided and <redoc> tag is not found on the page',
    );
  });
});
