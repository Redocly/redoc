import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProtoDefinition } from '../../types/proto.js';

import { resolveSpec } from '../resolveSpec.js';
import { DefinitionLoadError } from '../definitionLoadError.js';
import { prefetchDefinition } from '../definitionRequest.js';

const FILES: Record<string, string> = {
  'https://example.com/protos/cafe.proto':
    'syntax = "proto3";\npackage cafe;\nimport "menu.proto";\nservice Menu { rpc Get(Item) returns (Item); }\n',
  'https://example.com/protos/menu.proto': 'syntax = "proto3";\npackage cafe;\nmessage Item {}\n',
};

function stubFetch(files: Record<string, string>): string[] {
  const requested: string[] = [];
  vi.stubGlobal('fetch', async (input: URL | string) => {
    const url = String(input);
    requested.push(url);
    return url in files ? new Response(files[url]) : new Response('', { status: 404 });
  });
  return requested;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('resolveSpec with a .proto URL', () => {
  it('loads a .proto file and its import when the first request for each gets no response', async () => {
    const failed = new Set<string>();
    vi.stubGlobal('fetch', async (input: URL | string) => {
      const url = String(input);
      if (!failed.has(url)) {
        failed.add(url);
        throw new TypeError('Failed to fetch');
      }
      return new Response(FILES[url]);
    });

    const resolved = await resolveSpec({
      specUrl: 'https://example.com/protos/cafe.proto',
      skipBundle: false,
    });

    expect((resolved.document as ProtoDefinition).messages.map(({ name }) => name)).toContain(
      'Item',
    );
  });

  it('reads the entry file of a URL with a query string from its prefetch, once', async () => {
    const versioned = 'https://example.com/protos/cafe.proto?v=2';
    const requested = stubFetch({
      ...FILES,
      [versioned]: FILES['https://example.com/protos/cafe.proto'],
    });

    prefetchDefinition(versioned);
    const resolved = await resolveSpec({ specUrl: versioned, skipBundle: false });

    expect(resolved.type).toBe('grpc');
    expect(requested).toEqual([versioned, 'https://example.com/protos/menu.proto']);
  });

  it('parses the file and its imports, fetched next to it', async () => {
    const requested = stubFetch(FILES);

    const resolved = await resolveSpec({
      specUrl: 'https://example.com/protos/cafe.proto',
      skipBundle: false,
    });

    expect(resolved.type).toBe('grpc');
    expect((resolved.document as ProtoDefinition).files.map((file) => file.path)).toEqual([
      'cafe.proto',
      'menu.proto',
    ]);
    expect(requested).toEqual([
      'https://example.com/protos/cafe.proto',
      'https://example.com/protos/menu.proto',
    ]);
  });

  it('reports a missing import and keeps the name of a type only it declares', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubFetch({
      'https://example.com/protos/cafe.proto': FILES['https://example.com/protos/cafe.proto'],
    });

    const resolved = await resolveSpec({
      specUrl: 'https://example.com/protos/cafe.proto',
      skipBundle: false,
    });

    expect((resolved.document as ProtoDefinition).services[0].methods[0]).toMatchObject({
      requestType: 'Item',
      responseType: 'Item',
    });
    expect(consoleError).toHaveBeenCalledWith(
      '[api-docs] %s:',
      'invalidValue',
      expect.objectContaining({
        message: expect.stringContaining('Import "menu.proto" in "cafe.proto" was not found'),
      }),
    );
    consoleError.mockRestore();
  });

  it('reports a missing entry file as a fetch error with its status', async () => {
    stubFetch({});

    await expect(
      resolveSpec({ specUrl: 'https://example.com/protos/cafe.proto', skipBundle: false }),
    ).rejects.toMatchObject({ stage: 'fetch', httpStatus: 404 });
  });

  it('reports a network failure as a fetch error', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(
      resolveSpec({ specUrl: 'https://example.com/protos/cafe.proto', skipBundle: false }),
    ).rejects.toMatchObject({ stage: 'fetch', httpStatus: 0 });
  });

  it.each([
    ['an encoded parent folder', '%2e%2e/secret.proto', 'https://example.com/secret.proto'],
    ['an absolute URL', 'https://evil.com/x.proto', 'https://evil.com/x.proto'],
  ])('fetches no import that leaves the entry folder through %s', async (_, name, outside) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const requested = stubFetch({
      'https://example.com/protos/cafe.proto': `syntax = "proto3";\npackage cafe;\nimport "${name}";\nmessage Item {}\n`,
      [outside]: 'syntax = "proto3";\nmessage Secret {}\n',
    });

    await resolveSpec({ specUrl: 'https://example.com/protos/cafe.proto', skipBundle: false });

    expect(requested.filter((url) => !url.startsWith('https://example.com/protos/'))).toEqual([]);
    vi.restoreAllMocks();
  });

  it('reports a type that does not resolve as a parse error', async () => {
    stubFetch({
      'https://example.com/protos/cafe.proto':
        'syntax = "proto3";\npackage cafe;\nservice Menu { rpc Get(Item) returns (Item); }\n',
    });

    const resolving = resolveSpec({
      specUrl: 'https://example.com/protos/cafe.proto',
      skipBundle: false,
    });

    await expect(resolving).rejects.toBeInstanceOf(DefinitionLoadError);
    await expect(resolving).rejects.toMatchObject({
      stage: 'parse',
      message: expect.stringContaining('no such type: Item (cafe.proto)'),
    });
  });
});

describe('resolveSpec with a parsed .proto definition as spec', () => {
  it.each([
    ['an object', (document: unknown) => JSON.parse(JSON.stringify(document)), true],
    ['JSON text', (document: unknown) => JSON.stringify(document), false],
  ])('returns the definition given as %s as a gRPC document', async (_, toSpec, skipBundle) => {
    stubFetch(FILES);
    const { document } = await resolveSpec({
      specUrl: 'https://example.com/protos/cafe.proto',
      skipBundle: false,
    });

    await expect(resolveSpec({ spec: toSpec(document), skipBundle })).resolves.toEqual({
      document,
      type: 'grpc',
    });
  });
});
