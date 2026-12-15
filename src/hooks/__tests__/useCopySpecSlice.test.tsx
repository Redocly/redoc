import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';

import type { PropsWithChildren, ReactElement } from 'react';
import type { GlobalStoreAtom } from '../../jotai/store.js';
import type { ApiSpecType } from '../../types/common.js';
import type { ApiItem, ApiItemContent } from '../../types/store.js';

import { contentType, itemVariant } from '../../types/common.js';
import { globalStoreAtom } from '../../jotai/store.js';
import { normalizeOptions } from '../../options/normalizeOptions.js';
import { useCopySpecSlice } from '../useCopySpecSlice.js';
import { parseProto } from '../../services/proto/index.js';

function expectDefined<T>(value: T | null | undefined): T {
  expect(value).toBeDefined();
  expect(value).not.toBeNull();
  return value as T;
}

const SDL = 'type Query {\n  menu: [String]\n  other: Int\n}\n';

function makeRoute(path: string, content: Partial<ApiItemContent>): ApiItem {
  return {
    type: 'link',
    link: path,
    routeSlug: path,
    label: path,
    content: { contentType: contentType.ITEM, children: [], ...content },
  };
}

function renderCopySpecSlice({
  specType,
  definition,
  definitionUrl = '/specs/api.graphql',
  downloadUrls = [],
  routes,
  pageSlug,
  schemaDefinitionsTagName,
}: {
  specType: ApiSpecType;
  definition: GlobalStoreAtom['definition'];
  definitionUrl?: string | null;
  downloadUrls?: { url: string }[];
  schemaDefinitionsTagName?: string;
  routes: ApiItem[];
  pageSlug: string;
}) {
  const store = createStore();
  store.set(globalStoreAtom, {
    items: routes,
    store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
    options: normalizeOptions({
      specType,
      downloadUrls,
      metadata: {},
      basePath: '',
      schemaDefinitionsTagName,
    }),
    definition,
    definitionUrl: definitionUrl ?? undefined,
  });

  const wrapper = ({ children }: PropsWithChildren): ReactElement => (
    <JotaiProvider store={store}>{children}</JotaiProvider>
  );
  return renderHook(() => useCopySpecSlice(pageSlug), { wrapper });
}

describe('useCopySpecSlice — GraphQL', () => {
  it('returns a graphql slice for an operation page backed by an SDL string', async () => {
    const { result } = renderCopySpecSlice({
      specType: 'graphql',
      definition: SDL,
      routes: [makeRoute('menu', { itemVariant: itemVariant.QUERY, meta: { name: 'menu' } })],
      pageSlug: 'menu',
    });

    const slice = expectDefined(result.current);
    expect(slice.contentKind).toBe('graphql');
    expect(slice.scope).toEqual({
      kind: 'graphql-operation',
      operationType: 'query',
      name: 'menu',
    });
    expect(slice.specUrl).toBe('/specs/api.graphql');

    const text = await slice.getText();
    expect(text).toContain('menu: [String]');
    expect(text).not.toContain('other: Int');
  });

  it('returns the raw SDL for the overview page', async () => {
    const { result } = renderCopySpecSlice({
      specType: 'graphql',
      definition: SDL,
      routes: [makeRoute('overview', { contentType: contentType.OVERVIEW })],
      pageSlug: 'overview',
    });

    const slice = expectDefined(result.current);
    await expect(slice.getText()).resolves.toBe(SDL);
  });

  it('slices a group page from its member items', async () => {
    const group: ApiItem = {
      type: 'group',
      link: 'queries',
      routeSlug: 'queries',
      label: 'Queries',
      content: { contentType: contentType.GROUP, children: [] },
      items: [
        makeRoute('queries/menu', { itemVariant: itemVariant.QUERY, meta: { name: 'menu' } }),
        makeRoute('queries/other', { itemVariant: itemVariant.QUERY, meta: { name: 'other' } }),
      ],
    };
    const { result } = renderCopySpecSlice({
      specType: 'graphql',
      definition: SDL,
      routes: [group],
      pageSlug: 'queries',
    });

    const slice = expectDefined(result.current);
    expect(slice.scope).toEqual({
      kind: 'graphql-group',
      label: 'Queries',
      members: [
        { kind: 'graphql-operation', operationType: 'query', name: 'menu' },
        { kind: 'graphql-operation', operationType: 'query', name: 'other' },
      ],
    });

    const text = await slice.getText();
    expect(text).toContain('menu: [String]');
    expect(text).toContain('other: Int');
  });

  it('resolves slugs case-insensitively and falls back to the root page for the base path', () => {
    const mixedCase = renderCopySpecSlice({
      specType: 'graphql',
      definition: SDL,
      routes: [makeRoute('menu', { itemVariant: itemVariant.QUERY, meta: { name: 'menu' } })],
      pageSlug: 'MENU',
    });
    expect(expectDefined(mixedCase.result.current).scope).toEqual({
      kind: 'graphql-operation',
      operationType: 'query',
      name: 'menu',
    });

    const rootFallback = renderCopySpecSlice({
      specType: 'graphql',
      definition: SDL,
      routes: [makeRoute('overview', { contentType: contentType.OVERVIEW })],
      pageSlug: '',
    });
    expect(expectDefined(rootFallback.result.current).scope).toEqual({ kind: 'document' });

    const unknown = renderCopySpecSlice({
      specType: 'graphql',
      definition: SDL,
      routes: [],
      pageSlug: 'ghost',
    });
    expect(unknown.result.current).toBeNull();
  });

  it('rejects getText when the slicer produces no content', async () => {
    const { result } = renderCopySpecSlice({
      specType: 'openapi',
      definition: { openapi: '3.1.0', info: {}, paths: {}, components: { schemas: {} } },
      routes: [
        makeRoute('schemas/ghost', {
          itemVariant: itemVariant.SCHEMA,
          meta: { name: 'Ghost' },
        }),
      ],
      pageSlug: 'schemas/ghost',
    });

    const slice = expectDefined(result.current);
    await expect(slice.getText()).rejects.toThrow('no content produced');
  });

  it('falls back to the first download url when there is no definition url', () => {
    const route = makeRoute('menu', { itemVariant: itemVariant.QUERY, meta: { name: 'menu' } });

    const withDownloadUrl = renderCopySpecSlice({
      specType: 'graphql',
      definition: SDL,
      definitionUrl: null,
      downloadUrls: [{ url: 'https://api.example.com/schema.graphql' }],
      routes: [route],
      pageSlug: 'menu',
    });
    expect(expectDefined(withDownloadUrl.result.current).specUrl).toBe(
      'https://api.example.com/schema.graphql',
    );

    const withoutUrls = renderCopySpecSlice({
      specType: 'graphql',
      definition: SDL,
      definitionUrl: null,
      routes: [route],
      pageSlug: 'menu',
    });
    expect(expectDefined(withoutUrls.result.current).specUrl).toBeUndefined();
  });

  it('returns null without a definition', () => {
    const { result } = renderCopySpecSlice({
      specType: 'graphql',
      definition: undefined,
      routes: [makeRoute('menu', { itemVariant: itemVariant.QUERY, meta: { name: 'menu' } })],
      pageSlug: 'menu',
    });

    expect(result.current).toBeNull();
  });
});

describe('useCopySpecSlice — title', () => {
  it('titles the copy with the page label', () => {
    const route = makeRoute('pets', { itemVariant: itemVariant.SCHEMA, meta: { name: 'Pet' } });
    route.label = 'Pet';
    const { result } = renderCopySpecSlice({
      specType: 'openapi',
      definition: { openapi: '3.1.0', info: { title: 'Petstore' } },
      routes: [route],
      pageSlug: 'pets',
    });

    expect(expectDefined(result.current).title).toBe('Pet');
  });
});

describe('useCopySpecSlice — OpenAPI regression', () => {
  it('keeps yaml slices working for record definitions', async () => {
    const definition = {
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {
        '/pets': { get: { operationId: 'listPets', responses: { '200': { description: 'ok' } } } },
      },
    };
    const { result } = renderCopySpecSlice({
      specType: 'openapi',
      definition,
      routes: [
        makeRoute('pets/get', {
          itemVariant: itemVariant.HTTP_ITEM,
          meta: { pointer: '/paths/~1pets/get', isWebhook: false },
        }),
      ],
      pageSlug: 'pets/get',
    });

    const slice = expectDefined(result.current);
    expect(slice.contentKind).toBe('yaml');
    await expect(slice.getText()).resolves.toMatch(/^openapi: 3\.1\.0\n/);
  });

  it('copies the schemas of the schema definitions tag page set in the options', async () => {
    const { result } = renderCopySpecSlice({
      specType: 'openapi',
      definition: {
        openapi: '3.1.0',
        info: { title: 'Pets', version: '1.0.0' },
        paths: {},
        components: { schemas: { Pet: { type: 'object' } } },
      },
      schemaDefinitionsTagName: 'Schemas',
      routes: [makeRoute('schemas', { contentType: contentType.GROUP, meta: { name: 'Schemas' } })],
      pageSlug: 'schemas',
    });

    await expect(expectDefined(result.current).getText()).resolves.toMatch(/\n {4}Pet:\n/);
  });
});

describe('useCopySpecSlice — gRPC', () => {
  it('copies the whole API as proto on the overview page', async () => {
    const definition = await parseProto({
      entry: 'cafe.proto',
      read: async () =>
        'syntax = "proto3";\npackage cafe.v1;\n\nservice Menu {\n  rpc GetMenu(MenuRequest) returns (MenuReply);\n  rpc ListDrinks(MenuRequest) returns (MenuReply);\n}\n\nmessage MenuRequest {}\n\nmessage MenuReply {\n  repeated string names = 1;\n}\n',
    });
    const { result } = renderCopySpecSlice({
      specType: 'grpc',
      definition,
      routes: [makeRoute('overview', { contentType: contentType.OVERVIEW })],
      pageSlug: 'overview',
    });

    const slice = expectDefined(result.current);
    expect(slice.contentKind).toBe('proto');
    const text = await slice.getText();
    expect(text).toContain('rpc GetMenu(MenuRequest) returns (MenuReply);');
    expect(text).toContain('rpc ListDrinks(MenuRequest) returns (MenuReply);');
    expect(text).toContain('message MenuReply {\n  repeated string names = 1;\n}');
  });
});
