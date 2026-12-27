import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';

import { init } from '../standalone.js';
import { prepareApiDocs } from '../RedocStandalone.js';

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
  info: { title: 'Inline definition object', version: '9.9.9' },
  paths: {
    '/ping': {
      get: {
        operationId: 'ping',
        summary: 'Ping from an inline object',
        responses: { '200': { description: 'Pong.' } },
      },
    },
  },
};

const DOWNLOAD_URLS = [{ title: 'Bespoke download', url: '/specs/cafe.yaml' }];

const mountedRoots: ReturnType<typeof init>[] = [];

function mount(...args: Parameters<typeof init>): ReturnType<typeof init> {
  const root = init(...args);
  mountedRoots.push(root);
  return root;
}

describe('standalone init()', () => {
  let host: HTMLElement;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    host = document.createElement('redoc');
    document.body.appendChild(host);
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
    consoleError.mockRestore();
    document.body.innerHTML = '';
    // The published theme's useActiveSectionId leaves a 10ms initial-scan timer
    // running; let it fire while jsdom still exists or it crashes the run.
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  it('renders into an explicit container that is not the <redoc> element', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    mount(definition, { disableTelemetry: true }, container);

    await waitFor(() => expect(container.textContent).toContain('Inline definition object'));
    expect(host.innerHTML).toBe('');
  });

  it('carries object-valued options that no attribute could express', async () => {
    mount(definition, { disableTelemetry: true, downloadUrls: DOWNLOAD_URLS }, host);

    await waitFor(() => expect(host.textContent).toContain('Bespoke download'));
  });

  it('shows the labels from the options', async () => {
    const labels = { 'search.navbar.label': 'Suche' };

    mount(definition, { disableTelemetry: true, labels }, host);

    await waitFor(() => expect(host.textContent).toContain('Suche'));
  });

  it('shows the labels from the element attribute', async () => {
    host.setAttribute('labels', '{"search.navbar.label": "Suche"}');

    mount(definition, { disableTelemetry: true }, host);

    await waitFor(() => expect(host.textContent).toContain('Suche'));
  });

  it('renders when window is a proxy of the global scope, as in a micro-frontend sandbox', async () => {
    const sandboxWindow = new Proxy(window, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key);
        return typeof value === 'function' && !/^[A-Z]/.test(String(key))
          ? value.bind(target)
          : value;
      },
    });
    vi.stubGlobal('window', sandboxWindow);
    try {
      mount(definition, { disableTelemetry: true }, host);

      await waitFor(() => expect(host.textContent).toContain('Inline definition object'));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('throws the directed error when no element is given and no <redoc> tag exists', () => {
    host.remove();

    expect(() => mount(definition, {}, null)).toThrow(
      '"element" argument is not provided and <redoc> tag is not found on the page',
    );
  });

  describe('hash-router deep links', () => {
    afterEach(() => {
      window.location.hash = '';
    });

    it('restores a separator that was percent-encoded in transit', async () => {
      window.location.hash = '#/ping%23ping/request';

      mount(definition, { disableTelemetry: true }, host);

      expect(window.location.hash).toBe('#/ping#ping/request');
      await waitFor(() => expect(host.textContent).toContain('Ping from an inline object'));
    });

    it('restores it again when a mangled link lands on an open page', async () => {
      mount(definition, { disableTelemetry: true }, host);
      await waitFor(() => expect(host.textContent).toContain('Inline definition object'));

      window.location.hash = '#/ping%23ping/request';

      await waitFor(() => expect(window.location.hash).toBe('#/ping#ping/request'));
    });

    it('removes its hashchange listener when the root unmounts', () => {
      const add = vi.spyOn(window, 'addEventListener');
      const remove = vi.spyOn(window, 'removeEventListener');
      const hashListeners = (spy: typeof add): unknown[] =>
        spy.mock.calls.filter(([type]) => type === 'hashchange').map(([, listener]) => listener);
      try {
        const root = mount(definition, { disableTelemetry: true }, host);
        const installed = hashListeners(add);
        root.unmount();

        expect(installed).not.toEqual([]);
        expect(hashListeners(remove)).toEqual(expect.arrayContaining(installed));
      } finally {
        add.mockRestore();
        remove.mockRestore();
      }
    });

    async function renderedRouteHrefs(): Promise<(string | null)[]> {
      mount(definition, { disableTelemetry: true }, host);
      await waitFor(() => expect(host.querySelector('a[href*="#/other/ping"]')).not.toBeNull());
      return [...host.querySelectorAll('a[href*="#/"]')].map((a) => a.getAttribute('href'));
    }

    it('builds route links on the document URL when the base URL is another page, as in an about:srcdoc iframe', async () => {
      const baseURI = vi.spyOn(document, 'baseURI', 'get').mockReturnValue('https://parent.test/');
      try {
        const documentUrl = window.location.href.split('#')[0];
        const hrefs = await renderedRouteHrefs();

        expect(hrefs).toContain(`${documentUrl}#/other/ping`);
        expect(hrefs.filter((href) => !href?.startsWith(`${documentUrl}#/`))).toEqual([]);
      } finally {
        baseURI.mockRestore();
      }
    });

    it('keeps fragment-only route links when the base URL is the document URL', async () => {
      const hrefs = await renderedRouteHrefs();

      expect(hrefs).toContain('#/other/ping');
      expect(hrefs.filter((href) => !href?.startsWith('#/'))).toEqual([]);
    });
  });

  describe('history router', () => {
    afterEach(() => {
      window.history.replaceState(null, '', '/');
    });

    it.each([
      ['/docs', '/docs'],
      ['/docs/', '/docs'],
      ['/docs/index.html', '/docs'],
      ['/docs', 'docs'],
      ['/docs', '/docs/'],
    ])('opens the overview at %s with basePath %s', async (path, basePath) => {
      window.history.replaceState(null, '', path);

      mount(definition, { disableTelemetry: true, router: 'history', basePath }, host);

      await waitFor(() => expect(host.querySelector('[data-section-id="/docs"]')).not.toBeNull());
      expect(host.querySelector('.not-found-page')).toBeNull();
    });

    it('opens an operation at its path with a trailing slash', async () => {
      window.history.replaceState(null, '', '/docs/other/ping/');

      mount(definition, { disableTelemetry: true, router: 'history', basePath: '/docs' }, host);

      await waitFor(() =>
        expect(host.querySelector('[data-section-id="/docs/other/ping"]')).not.toBeNull(),
      );
      expect(host.querySelector('.not-found-page')).toBeNull();
    });
  });

  describe('option precedence', () => {
    it('lets an attribute override the same option passed to init', async () => {
      host.setAttribute('hide-download-buttons', 'false');

      mount(
        definition,
        { disableTelemetry: true, downloadUrls: DOWNLOAD_URLS, hideDownloadButtons: true },
        host,
      );

      await waitFor(() => expect(host.textContent).toContain('Bespoke download'));
    });

    it('applies the init option when no attribute contradicts it', async () => {
      mount(
        definition,
        { disableTelemetry: true, downloadUrls: DOWNLOAD_URLS, hideDownloadButtons: true },
        host,
      );

      await waitFor(() => expect(host.textContent).toContain('Inline definition object'));
      expect(host.textContent).not.toContain('Bespoke download');
    });
  });

  describe('download panel defaults', () => {
    const SPEC_URL = 'http://localhost/specs/inline.json';

    beforeEach(() => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(() =>
          Promise.resolve(
            new Response(JSON.stringify(definition), {
              headers: { 'content-type': 'application/json' },
            }),
          ),
        ),
      );
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('offers the spec URL for download when downloadUrls is not configured', async () => {
      mount(SPEC_URL, { disableTelemetry: true }, host);

      await waitFor(() => expect(host.textContent).toContain('inline.json'));
    });

    it('loads a spec URL that has surrounding whitespace', async () => {
      mount(`  ${SPEC_URL}\n`, { disableTelemetry: true }, host);

      await waitFor(() => expect(host.textContent).toContain('Inline definition object'));
      expect(fetch).toHaveBeenCalled();
    });

    it('requests the spec URL once, before the first render', async () => {
      mount(SPEC_URL, { disableTelemetry: true }, host);
      expect(fetch).toHaveBeenCalledTimes(1);

      await waitFor(() => expect(host.textContent).toContain('Inline definition object'));
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('requests the spec URL once more after the previous root unmounted', async () => {
      mount(SPEC_URL, { disableTelemetry: true }, host).unmount();
      const next = document.createElement('redoc');
      document.body.appendChild(next);

      mount(SPEC_URL, { disableTelemetry: true }, next);

      await waitFor(() => expect(next.textContent).toContain('Inline definition object'));
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('requests each spec URL once when two elements load different URLs', async () => {
      const other = document.createElement('redoc');
      document.body.appendChild(other);

      mount(SPEC_URL, { disableTelemetry: true }, host);
      mount(`${SPEC_URL}?copy=2`, { disableTelemetry: true }, other);

      await waitFor(() => expect(host.textContent).toContain('Inline definition object'));
      await waitFor(() => expect(other.textContent).toContain('Inline definition object'));
      expect(
        vi
          .mocked(fetch)
          .mock.calls.map(([url]) => String(url))
          .sort(),
      ).toEqual([SPEC_URL, `${SPEC_URL}?copy=2`]);
    });

    it('requests once per element when two elements load the same URL', async () => {
      const other = document.createElement('redoc');
      document.body.appendChild(other);

      mount(SPEC_URL, { disableTelemetry: true }, host);
      mount(SPEC_URL, { disableTelemetry: true }, other);

      await waitFor(() => expect(host.textContent).toContain('Inline definition object'));
      await waitFor(() => expect(other.textContent).toContain('Inline definition object'));
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('releases the early request of a root unmounted before it loads', async () => {
      mount(SPEC_URL, { disableTelemetry: true }, host).unmount();

      await prepareApiDocs({ specUrl: SPEC_URL });

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('requests nothing early when skipBundle rejects a spec URL', async () => {
      mount(SPEC_URL, { disableTelemetry: true, skipBundle: true }, host);

      await waitFor(() => expect(host.textContent).toContain('Failed to load API description'));
      expect(fetch).not.toHaveBeenCalled();
    });

    it('keeps explicit downloadUrls instead of the spec URL', async () => {
      mount(SPEC_URL, { disableTelemetry: true, downloadUrls: DOWNLOAD_URLS }, host);

      await waitFor(() => expect(host.textContent).toContain('Bespoke download'));
      expect(host.textContent).not.toContain('inline.json');
    });

    it('renders no download panel for an inline spec without downloadUrls', async () => {
      mount(definition, { disableTelemetry: true }, host);

      await waitFor(() => expect(host.textContent).toContain('Inline definition object'));
      expect(host.textContent).not.toContain('Download OpenAPI description');
    });
  });
});
