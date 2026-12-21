import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

import { loadAndBundleDefinition } from '../loadAndBundleSpec.js';
import { definitionRequestUrl, prefetchDefinition } from '../definitionRequest.js';
import { DefinitionLoadError } from '../definitionLoadError.js';
import { prepareApiDocs } from '../../RedocStandalone.js';
import { collectReportedErrors } from '../../telemetry/reportError.js';

const v2 = {
  asyncapi: '2.6.0',
  info: { title: 'Lights', version: '1.0.0' },
  servers: { production: { url: 'mqtt://broker.example.com:1883/v1', protocol: 'mqtt' } },
  channels: {
    'light/measured': {
      subscribe: { operationId: 'onLight', message: { payload: { type: 'string' } } },
    },
  },
};

describe('loadAndBundleDefinition', () => {
  it('renders a description the bundler throws on, unbundled, and reports the error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const finish = collectReportedErrors();

    const { items, store } = await prepareApiDocs({
      spec: {
        openapi: '3.1.0',
        info: { title: 'Pets', version: '1.0.0' },
        paths: {
          '/pets': {
            get: {
              summary: 'List pets',
              responses: {
                '200': {
                  description: 'OK',
                  content: {
                    'application/json': {
                      schema: {
                        oneOf: [{ $ref: '#/components/schemas/Cat' }],
                        discriminator: null,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        components: { schemas: { Cat: { type: 'object' } } },
      },
    });

    expect(finish().map(({ id }) => id)).toEqual(['bundleDocument']);
    expect(JSON.stringify(items)).toContain('List pets');
    expect(store.buildErrors).toBeUndefined();
    vi.restoreAllMocks();
  });

  it.each([
    ['not an API description', { foo: 1 }, 'Unsupported specification'],
    ['an unsupported OpenAPI version', { openapi: '4.0.0', paths: {} }, 'Unsupported OpenAPI'],
  ])('still fails to load a document that is %s', async (_, spec, message) => {
    await expect(loadAndBundleDefinition(spec)).rejects.toThrow(message);
  });

  it('bundles an AsyncAPI 2.x spec object and leaves the input at 2.x', async () => {
    const spec = structuredClone(v2);

    const bundled = (await loadAndBundleDefinition(spec)) as Record<string, unknown>;

    expect(bundled.asyncapi).toBe('2.6.0');
    expect(spec.asyncapi).toBe('2.6.0');
    expect(spec.channels['light/measured'].subscribe).toBeDefined();
  });

  it.each([false, true])(
    'converts a 2.x spec to 3.0 and leaves the input at 2.x (skipBundle: %s)',
    async (skipBundle) => {
      const spec = structuredClone(v2);

      const { document } = await prepareApiDocs({ spec, options: { skipBundle } });
      const converted = document as Record<string, any>;

      expect(converted.asyncapi).toBe('3.0.0');
      expect(converted.servers.production).toMatchObject({
        host: 'broker.example.com:1883',
        pathname: '/v1',
      });
      expect(converted.operations.onLight).toMatchObject({
        action: 'send',
        channel: { $ref: '#/channels/light~1measured' },
      });
      expect(spec.asyncapi).toBe('2.6.0');
      expect(spec.channels['light/measured'].subscribe).toBeDefined();
    },
  );

  describe('relative spec URLs', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      window.history.replaceState(null, '', '/');
    });

    it('resolves a relative spec URL against the page, not the site root', async () => {
      window.history.replaceState(null, '', '/docs/sub/index.html');
      const fetchMock = vi.fn().mockResolvedValue(
        new Response('openapi: 3.1.0\ninfo: {title: T, version: "1"}\npaths: {}\n', {
          status: 200,
          headers: { 'content-type': 'application/yaml' },
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      await loadAndBundleDefinition('openapi.yaml');

      expect(String(fetchMock.mock.calls[0][0])).toBe(
        `${window.location.origin}/docs/sub/openapi.yaml`,
      );
    });

    it.each([
      ['a YAML syntax error', 'parse', 'openapi: 3.1.0\ninfo:\n  title: T\n   version: 1\n'],
      ['an unsupported document', 'bundle', 'foo: 1\n'],
    ])('reports %s at any URL as stage %s', async (_, stage, body) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body, { status: 200 })),
      );

      for (const url of ['openapi.yaml', 'v3/api-docs']) {
        const error = await loadAndBundleDefinition(url).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(DefinitionLoadError);
        expect(error).toMatchObject({ stage, httpStatus: 200 });
      }
    });

    it('resolves a relative $ref in an inline spec against the page', async () => {
      window.history.replaceState(null, '', '/docs/sub/index.html');
      const fetchMock = vi.fn().mockResolvedValue(
        new Response('type: object\nproperties: {id: {type: string}}\n', {
          status: 200,
          headers: { 'content-type': 'application/yaml' },
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const bundled = (await loadAndBundleDefinition({
        openapi: '3.1.0',
        info: { title: 'T', version: '1' },
        paths: {},
        components: { schemas: { Pet: { $ref: 'schemas/pet.yaml' } } },
      })) as { components: { schemas: Record<string, Record<string, unknown>> } };

      expect(String(fetchMock.mock.calls[0][0])).toBe(
        `${window.location.origin}/docs/sub/schemas/pet.yaml`,
      );
      // the bundler hoists the external file into components
      expect(bundled.components.schemas.pet).toMatchObject({ type: 'object' });
    });
  });

  describe('pages whose URL is not http or https', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      document.querySelector('base')?.remove();
    });

    function setPageUrl(href: string) {
      const base = document.createElement('base');
      base.href = href;
      document.head.append(base);
    }

    it('resolves a relative $ref in an inline spec against the page URL and fetches it', async () => {
      setPageUrl('vscode-webview://panel/docs/index.html');
      const fetchMock = vi.fn(
        async () => new Response('type: object\nproperties: {id: {type: string}}\n'),
      );
      vi.stubGlobal('fetch', fetchMock);

      const bundled = (await loadAndBundleDefinition({
        openapi: '3.1.0',
        info: { title: 'T', version: '1' },
        paths: {},
        components: { schemas: { Pet: { $ref: 'schemas/pet.yaml' } } },
      })) as { components: { schemas: Record<string, Record<string, unknown>> } };

      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        'vscode-webview://panel/docs/schemas/pet.yaml',
      ]);
      expect(bundled.components.schemas.pet).toMatchObject({ type: 'object' });
    });

    it('resolves an absolute $ref and leaves a relative one unresolved on a blob: page, reporting nothing', async () => {
      setPageUrl('blob:https://example.com/0b6c2f1e-6d3a-4f0e-9a51-2b7f4c1d8e90');
      const fetchMock = vi.fn(async () => new Response('type: object\n'));
      vi.stubGlobal('fetch', fetchMock);
      const finish = collectReportedErrors();

      const bundled = (await loadAndBundleDefinition({
        openapi: '3.1.0',
        info: { title: 'T', version: '1' },
        paths: {},
        components: {
          schemas: {
            Pet: { $ref: 'schemas/pet.yaml' },
            Cat: { $ref: 'https://example.com/schemas/cat.yaml' },
          },
        },
      })) as { components: { schemas: Record<string, unknown> } };

      expect(finish()).toEqual([]);
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        'https://example.com/schemas/cat.yaml',
      ]);
      expect(bundled.components.schemas.Pet).toEqual({ $ref: 'schemas/pet.yaml' });
      expect(bundled.components.schemas.cat).toEqual({ type: 'object' });
    });

    it('does not read a relative $ref of a data: document from the page', async () => {
      const specUrl = `data:text/yaml,${encodeURIComponent(
        'openapi: 3.1.0\ninfo: {title: T, version: "1"}\npaths: {}\ncomponents: {schemas: {Pet: {$ref: "schemas/pet.yaml"}}}\n',
      )}`;
      const fetchMock = vi.fn(async (url: string) =>
        url.startsWith('data:')
          ? new Response(decodeURIComponent(url.slice(url.indexOf(',') + 1)))
          : new Response('type: object\n'),
      );
      vi.stubGlobal('fetch', fetchMock);
      const finish = collectReportedErrors();

      const bundled = (await loadAndBundleDefinition(specUrl)) as {
        components: { schemas: Record<string, unknown> };
      };

      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([specUrl]);
      expect(bundled.components.schemas.Pet).toEqual({ $ref: 'schemas/pet.yaml' });
      expect(finish()).toEqual([]);
    });

    it('reads a spec URL on a file: page with one request, the prefetched one', async () => {
      setPageUrl('file://share/docs/index.html');
      const fetchMock = vi.fn(
        async () => new Response('openapi: 3.1.0\ninfo: {title: T, version: "1"}\npaths: {}\n'),
      );
      vi.stubGlobal('fetch', fetchMock);

      prefetchDefinition('openapi.yaml');
      const bundled = (await loadAndBundleDefinition('openapi.yaml')) as Record<string, unknown>;

      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        'file://share/docs/openapi.yaml',
      ]);
      expect(bundled.openapi).toBe('3.1.0');
    });
  });
});

describe('prefetchDefinition', () => {
  const definition = '{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{}}';
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response(definition, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the request the load sends, and the load uses its response once', async () => {
    prefetchDefinition('prefetched.json');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${window.location.origin}/prefetched.json`);

    await loadAndBundleDefinition('prefetched.json');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await loadAndBundleDefinition('prefetched.json');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('leaves an inline spec and another URL to their own requests', async () => {
    prefetchDefinition('first.json');

    await loadAndBundleDefinition(JSON.parse(definition));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await loadAndBundleDefinition('second.json');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await loadAndBundleDefinition('first.json');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('answers a URL with a query string with its own prefetch', async () => {
    prefetchDefinition('versioned.json?v=2');

    await loadAndBundleDefinition('versioned.json?v=2');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${window.location.origin}/versioned.json?v=2`);
  });

  it('answers two loads of the same URL with one prefetch each', async () => {
    prefetchDefinition('twice.json');
    prefetchDefinition('twice.json');

    await Promise.all([
      loadAndBundleDefinition('twice.json'),
      loadAndBundleDefinition('twice.json'),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('drops a released prefetch and cancels its body', async () => {
    const cancel = vi.fn(async () => {});
    fetchMock.mockResolvedValueOnce({ body: { cancel } });

    prefetchDefinition('released.json')();
    await loadAndBundleDefinition('released.json');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
  });

  it('keeps the body of a prefetch a load used when it is released', async () => {
    const cancel = vi.fn(async () => {});
    fetchMock.mockResolvedValueOnce({ body: { cancel } });

    const release = prefetchDefinition('used.json');
    await loadAndBundleDefinition('used.json').catch(() => {});
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('reports no unhandled rejection for a failed request nobody uses', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const release = prefetchDefinition('unused.json');
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('JSON descriptions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function load(body: string): Promise<Record<string, unknown>> {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );
    return loadAndBundleDefinition('api.json');
  }

  const withCase = (value: string) =>
    `{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{},"x-case":${value}}`;

  it.each([
    ['a __proto__ key', '{"__proto__":{"x":1}}'],
    ['a merge key', '{"<<":{"x":1},"y":2}'],
    ['a large integer', '12345678901234567890'],
    ['negative zero', '-0'],
    ['escapes', '"a\\/b\\u00e9\\ud83d\\ude00\\n"'],
    ['a lone surrogate', '"\\ud800"'],
    ['numeric-like keys', '{"b":1,"a":2,"1":3}'],
    ['a date-like string', '"2024-01-01"'],
    ['a trailing comma', '{"a":1,}'],
  ])('reads %s as the YAML parser does', async (_, value) => {
    const json = await load(withCase(value));
    const yaml = await load(`# YAML\n${withCase(value)}`);

    expect(json).toStrictEqual(yaml);
    expect(JSON.stringify(json)).toBe(JSON.stringify(yaml));
  });

  it('reads negative zero as negative zero', async () => {
    expect(Object.is((await load(withCase('-0')))['x-case'], -0)).toBe(true);
  });

  it('reads a document with a byte order mark as the YAML parser does', async () => {
    expect(await load(`\uFEFF${withCase('1')}`)).toStrictEqual(await load(withCase('1')));
  });

  it.each([
    ['keeps the last of duplicate keys', '{"a":1,"a":2}'],
    ['reads a number too large for a double as Infinity', '1e400'],
    ['reads nesting deeper than 100 levels', `${'['.repeat(101)}${']'.repeat(101)}`],
  ])('%s, which the YAML parser rejects or reads differently', async (_, value) => {
    const json = await load(withCase(value));
    expect(json['x-case']).toEqual(JSON.parse(value));
    const yaml = await load(`# YAML\n${withCase(value)}`).catch((error: unknown) => error);
    const yamlCase =
      yaml instanceof DefinitionLoadError
        ? yaml.stage
        : (yaml as Record<string, unknown>)['x-case'];
    expect(yamlCase).not.toEqual(json['x-case']);
  });
});

describe('definitionRequestUrl', () => {
  afterEach(() => {
    document.querySelector('base')?.remove();
  });

  it('resolves against a page whose scheme is not http, https or file', () => {
    const base = document.createElement('base');
    base.href = 'vscode-webview://panel/docs/index.html';
    document.head.append(base);
    expect(definitionRequestUrl('schema.graphql')).toBe(
      'vscode-webview://panel/docs/schema.graphql',
    );
  });
});
