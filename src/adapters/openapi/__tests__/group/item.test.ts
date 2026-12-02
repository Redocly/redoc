import { describe, it, expect, vi, beforeEach } from 'vitest';

import type { ApiItem } from '../../../../types/store.js';
import type {
  OperationInfo,
  OpenApiBuildContext as BuildContext,
  TagData,
  OpenAPIDefinition,
  OpenAPITag,
} from '../../../../types/openapi.js';

import { buildGroupContent } from '../../group/content.js';
import { addTagItems, processTagGroups, processRootTags } from '../../group/item.js';
import { openApiContext } from '../../buildContext.js';
import { createBuildContext } from '../../build/context.js';
import { indexSchemaNamesByTag } from '../../utils/schema-tags.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { toRecord } from '../../../helpers.js';
import { createOpenApiStoreContext } from '../../resolver.js';

const mockedGroupContent = { contentType: 'group' as const, children: [] };
const mockedItemContent = { contentType: 'item' as const, children: [] };

vi.mock('../../group/content.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildGroupContent: vi.fn(() => mockedGroupContent),
}));

vi.mock('../../items/operation/content.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildItemContent: vi.fn(() => mockedItemContent),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

function makeTagData(
  name: string,
  operations: OperationInfo[] = [],
  tagOverrides?: Partial<OpenAPITag>,
  children: string[] = [],
): TagData {
  return { tag: { name, ...tagOverrides }, operations, children };
}

const mockDocument: OpenAPIDefinition = {
  openapi: '3.0.0',
  info: { title: 'Test', version: '1.0' },
  paths: {},
};

const mockOptions = normalizeOptions({
  specType: 'openapi',
  downloadUrls: [],
  metadata: {},
  basePath: '/api',
});

function makeContext(tags: Record<string, TagData>, tagOrder?: string[]): BuildContext {
  return {
    storeCtx: createOpenApiStoreContext(toRecord(mockDocument)),
    document: mockDocument,
    options: mockOptions,
    basePath: '/api',
    downloadUrls: [],
    languages: [],
    tagsMap: new Map(Object.entries(tags)),
    collectedTagOrder: tagOrder ?? Object.keys(tags),
    schemaNamesByTag: indexSchemaNamesByTag(mockDocument, mockOptions.schemaDefinitionsTagName),
    badgeTags: [],
    processContent: true,
  };
}

const petsOperation: OperationInfo = {
  pointer: '/paths/~1pets/get',
  pathName: '/pets',
  httpVerb: 'get',
  isWebhook: false,
  isAdditionalOperation: false,
  tags: ['Pets'],
};

describe('addTagItems', () => {
  it('routes to processRootTags when no x-tagGroups present', () => {
    const context = makeContext({ Pets: makeTagData('Pets', [petsOperation]) });
    const document = { openapi: '3.0.0', info: { title: 'My API', version: '1.0.0' }, paths: {} };
    const items: ApiItem[] = [];

    openApiContext.run(context, () => addTagItems(document, items));

    expect(items[0]).toMatchObject({ type: 'group', label: 'Pets' });
  });

  it('renders the default "webhooks" tag alongside top-level tags when collected', () => {
    const webhookOp: OperationInfo = {
      pointer: '/webhooks/~1notification/post',
      pathName: '/notification',
      httpVerb: 'post',
      isWebhook: true,
      isAdditionalOperation: false,
      tags: ['webhooks'],
    };
    const context = makeContext(
      {
        tasks: makeTagData('tasks'),
        webhooks: makeTagData('webhooks', [webhookOp]),
      },
      ['webhooks'],
    );
    const document = {
      openapi: '3.1.0',
      info: { title: 'My API', version: '1.0.0' },
      paths: {},
      tags: [{ name: 'tasks' }],
    } as OpenAPIDefinition;
    const items: ApiItem[] = [];

    openApiContext.run(context, () => addTagItems(document, items));

    const labels = items.filter((i) => i.type === 'group').map((i) => i.label);
    expect(labels).toEqual(['tasks', 'webhooks']);
  });

  it('routes to processTagGroups when x-tagGroups present', () => {
    const context = makeContext({ Pets: makeTagData('Pets', [petsOperation]) });
    const document = {
      openapi: '3.0.0',
      info: { title: 'My API', version: '1.0.0' },
      paths: {},
      'x-tagGroups': [{ name: 'Animals', tags: ['Pets'] }],
    };
    const items: ApiItem[] = [];

    openApiContext.run(context, () => addTagItems(document, items));

    expect(items[0]).toMatchObject({ type: 'separator', label: 'Animals' });
    expect(items[1]).toMatchObject({ type: 'group', label: 'Pets' });
  });

  it('ignores x-tagGroups when any tag is nested', () => {
    const context = makeContext({
      Animals: makeTagData('Animals', [petsOperation], {}, ['Dogs']),
      Dogs: makeTagData('Dogs', [], { parent: 'Animals' }),
    });
    const document = {
      openapi: '3.0.0',
      info: { title: 'My API', version: '1.0.0' },
      paths: {},
      'x-tagGroups': [{ name: 'Some Group', tags: ['Animals'] }],
    } as OpenAPIDefinition;
    const items: ApiItem[] = [];

    openApiContext.run(context, () => addTagItems(document, items));

    expect(items.find((i) => i.type === 'separator')).toBeUndefined();
    expect(items.map((i) => i.label)).toEqual(['Animals']);
    const animals = items[0];
    const animalsChildGroups = (animals.items as ApiItem[]).filter((i) => i.type === 'group');
    expect(animalsChildGroups.map((g) => g.label)).toEqual(['Dogs']);
  });
});

describe('tag route slugs', () => {
  function operationTagged(tagName: string, pathName: string): OperationInfo {
    return {
      ...petsOperation,
      pointer: `/paths/${pathName.replaceAll('/', '~1')}/get`,
      pathName,
      tags: [tagName],
    };
  }

  function childGroups(item: ApiItem): ApiItem[] {
    return ((item.items as ApiItem[]) ?? []).filter((i) => i.type === 'group');
  }

  it('gives tags whose names slugify alike their own links, the first tag keeping the plain slug', () => {
    const context = makeContext({
      demo数据: makeTagData('demo数据', [operationTagged('demo数据', '/demo-data')]),
      demo数据备份: makeTagData('demo数据备份', [
        operationTagged('demo数据备份', '/demo-data-backup'),
      ]),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processRootTags(['demo数据', 'demo数据备份'], new Set(), items),
    );

    expect(items.map((i) => [i.link, i.routeSlug])).toEqual([
      ['/api/demo', '/api/demo'],
      ['/api/demo-1', '/api/demo-1'],
    ]);
    const [first, second] = items.map((group) =>
      (group.items as ApiItem[]).filter((i) => i.type === 'link').map((i) => i.link),
    );
    expect(first).toHaveLength(1);
    expect(first[0]).toMatch(/^\/api\/demo\//);
    expect(second).toHaveLength(1);
    expect(second[0]).toMatch(/^\/api\/demo-1\//);
  });

  it('keeps the old route of every page under a tag that got a suffix', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [operationTagged('Pets', '/pets')]),
      pets: makeTagData('pets', [operationTagged('pets', '/pets-legacy')]),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => processRootTags(['Pets', 'pets'], new Set(), items));

    const [kept, moved] = items;
    const [keptPage] = kept.items as ApiItem[];
    const [movedPage] = moved.items as ApiItem[];
    expect(keptPage.previousRouteSlug).toBeUndefined();
    expect(moved.previousRouteSlug).toBeUndefined();
    expect(movedPage.previousRouteSlug).toBe(movedPage.link?.replace('/api/pets-1/', '/api/pets/'));
  });

  it('gives tags that differ only in letter case their own links', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [operationTagged('Pets', '/pets')]),
      pets: makeTagData('pets', [operationTagged('pets', '/pets-legacy')]),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => processRootTags(['Pets', 'pets'], new Set(), items));

    expect(items.map((i) => i.link)).toEqual(['/api/pets', '/api/pets-1']);
  });

  it('keeps the link of a later tag whose plain slug equals a suffixed slug', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [operationTagged('Pets', '/pets')]),
      pets: makeTagData('pets', [operationTagged('pets', '/pets-legacy')]),
      'Pets 1': makeTagData('Pets 1', [operationTagged('Pets 1', '/pets-one')]),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processRootTags(['Pets', 'pets', 'Pets 1'], new Set(), items),
    );

    expect(items.map((i) => i.link)).toEqual(['/api/pets', '/api/pets-2', '/api/pets-1']);
    const [, moved, kept] = items.map((group) => (group.items as ApiItem[])[0]);
    expect(kept.previousRouteSlug).toBeUndefined();
    expect(moved.previousRouteSlug).toBe(moved.link?.replace('/api/pets-2/', '/api/pets/'));
  });

  it('dedupes tags listed in x-tagGroups and keeps one link for a tag listed in two groups', () => {
    const context = makeContext({
      Café: makeTagData('Café', [operationTagged('Café', '/cafe')]),
      Cafe: makeTagData('Cafe', [operationTagged('Cafe', '/cafe-plain')]),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processTagGroups(
        [
          { name: 'Menu', tags: ['Café', 'Cafe'] },
          { name: 'Favorites', tags: ['Café'] },
        ],
        items,
      ),
    );

    expect(items.filter((i) => i.type === 'group').map((i) => i.link)).toEqual([
      '/api/cafe',
      '/api/cafe-1',
      '/api/cafe',
    ]);
  });

  it('links child tag cards to the deduplicated child pages', () => {
    const context = makeContext({
      Animals: makeTagData('Animals', [], {}, ['Café', 'Cafe']),
      Café: makeTagData('Café', [operationTagged('Café', '/cafe')], { parent: 'Animals' }),
      Cafe: makeTagData('Cafe', [operationTagged('Cafe', '/cafe-plain')], { parent: 'Animals' }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processRootTags(['Animals', 'Café', 'Cafe'], new Set(['Café', 'Cafe']), items),
    );

    const childLinks = childGroups(items[0]).map((i) => i.link);
    expect(childLinks).toEqual(['/api/animals/cafe', '/api/animals/cafe-1']);
    const animalsContentCall = vi
      .mocked(buildGroupContent)
      .mock.calls.find(([args]) => args.tagName === 'Animals');
    expect(animalsContentCall?.[0].childTags?.map((c) => c.slug)).toEqual(childLinks);
  });

  it('keeps the plain slug for tags that slugify alike under different parents', () => {
    const context = makeContext({
      Animals: makeTagData('Animals', [], {}, ['Cats']),
      Plants: makeTagData('Plants', [], {}, ['cats']),
      Cats: makeTagData('Cats', [operationTagged('Cats', '/cats')], { parent: 'Animals' }),
      cats: makeTagData('cats', [operationTagged('cats', '/catnip')], { parent: 'Plants' }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processRootTags(['Animals', 'Plants', 'Cats', 'cats'], new Set(['Cats', 'cats']), items),
    );

    expect(items.flatMap(childGroups).map((i) => i.link)).toEqual([
      '/api/animals/cats',
      '/api/plants/cats',
    ]);
  });
});

describe('processTagGroups', () => {
  it('creates a separator and group items for each x-tagGroup', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [petsOperation]),
      Users: makeTagData('Users'),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processTagGroups(
        [
          { name: 'Animals', tags: ['Pets'] },
          { name: 'People', tags: ['Users'] },
        ],
        items,
      ),
    );

    expect(items.map((i) => i.label)).toEqual(['Animals', 'Pets', 'People', 'Users']);
    expect(items[0].type).toBe('separator');
    expect(items[1].type).toBe('group');
  });

  it('does not append tags that are not part of any x-tagGroup', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [petsOperation]),
      Users: makeTagData('Users'),
      Orphans: makeTagData('Orphans'),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processTagGroups([{ name: 'Animals', tags: ['Pets', 'Users'] }], items),
    );

    expect(items.map((i) => i.label)).toEqual(['Animals', 'Pets', 'Users']);
    expect(items.some((i) => i.label === 'Orphans')).toBe(false);
  });

  it('renders an x-tagGroups tag that is used by an operation but not declared in top-level tags (regression: museum.yml "Attractions")', () => {
    const document: OpenAPIDefinition = {
      openapi: '3.0.0',
      info: { title: 'Test', version: '1.0' },
      tags: [{ name: 'Accommodations' }] as OpenAPITag[],
      paths: {
        '/accommodations': {
          get: { operationId: 'listAccommodations', tags: ['Accommodations'], responses: {} },
        },
        '/attractions': {
          // 'Attractions' is used by this operation but NOT in the top-level tags array
          get: { operationId: 'listAttractions', tags: ['Attractions'], responses: {} },
        },
      },
      'x-tagGroups': [{ name: 'Travel services', tags: ['Accommodations', 'Attractions'] }],
    };

    const context = createBuildContext({
      document,
      options: mockOptions,
      basePath: '/api',
      storeCtx: createOpenApiStoreContext(toRecord(document)),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => addTagItems(document, items));

    expect(items.map((i) => i.label)).toEqual(['Travel services', 'Accommodations', 'Attractions']);
  });

  it('renders a tag in every group that lists it (no cross-group dedupe)', () => {
    const context = makeContext({ Pets: makeTagData('Pets', [petsOperation]) });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processTagGroups(
        [
          { name: 'A', tags: ['Pets'] },
          { name: 'B', tags: ['Pets'] },
        ],
        items,
      ),
    );

    // A tag listed in several groups renders once per group (with the same id/href) —
    // no cross-group deduplication.
    expect(items.map((i) => ({ type: i.type, label: i.label }))).toEqual([
      { type: 'separator', label: 'A' },
      { type: 'group', label: 'Pets' },
      { type: 'separator', label: 'B' },
      { type: 'group', label: 'Pets' },
    ]);
  });
});

describe('processRootTags', () => {
  it('calls buildGroupContent and pushes a group item with correct shape', () => {
    const context = makeContext({ Pets: makeTagData('Pets', [petsOperation]) });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => processRootTags(['Pets'], new Set(), items));

    expect(vi.mocked(buildGroupContent)).toHaveBeenCalledOnce();
    expect(items[0]).toMatchObject({
      type: 'group',
      label: 'Pets',
      link: '/api/pets',
      content: mockedGroupContent,
    });
  });

  it('skips child tags', () => {
    const context = makeContext({ Pets: makeTagData('Pets', [petsOperation]) });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => processRootTags(['Pets'], new Set(['Pets']), items));

    expect(items).toHaveLength(0);
  });
});

describe('OpenAPI 3.2 tag features', () => {
  it('badge/audience kind tags are excluded from navigation as child tags', () => {
    const context = makeContext({
      Animals: makeTagData('Animals', [petsOperation]),
      Premium: makeTagData('Premium', [], { kind: 'badge', parent: 'Animals' }),
      External: makeTagData('External', [], { kind: 'audience', parent: 'Animals' }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processRootTags(['Animals', 'Premium', 'External'], new Set(), items),
    );

    const groupLabels = items.filter((i) => i.type === 'group').map((i) => i.label);
    expect(groupLabels).toContain('Animals');
    expect(groupLabels).not.toContain('Premium');
    expect(groupLabels).not.toContain('External');
  });

  it('nested tags are rendered as children of their parent', () => {
    const context = makeContext({
      Animals: makeTagData('Animals', [petsOperation], {}, ['Dogs']),
      Dogs: makeTagData('Dogs', [], { parent: 'Animals' }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processRootTags(['Animals', 'Dogs'], new Set(['Dogs']), items),
    );

    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Animals');
    const childGroups = (items[0].items as ApiItem[]).filter((i) => i.type === 'group');
    expect(childGroups).toHaveLength(1);
    expect(childGroups[0].label).toBe('Dogs');
  });

  it('passes breadcrumbs to buildGroupContent for nested tags', () => {
    const context = makeContext({
      Animals: makeTagData('Animals', [], {}, ['Dogs']),
      Dogs: makeTagData('Dogs', [], { parent: 'Animals' }, ['Puppies']),
      Puppies: makeTagData('Puppies', [], { parent: 'Dogs' }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processRootTags(['Animals', 'Dogs', 'Puppies'], new Set(['Dogs', 'Puppies']), items),
    );

    const calls = vi.mocked(buildGroupContent).mock.calls;
    const puppiesCall = calls.find((c) => c[0].tagName === 'Puppies');
    expect(puppiesCall?.[0].breadcrumbs).toEqual([{ label: 'Animals' }, { label: 'Dogs' }]);
  });

  it('passes childTags to buildGroupContent for parent tags', () => {
    const context = makeContext({
      Animals: makeTagData('Animals', [], {}, ['Dogs', 'Cats']),
      Dogs: makeTagData('Dogs', [], { parent: 'Animals', summary: 'All dog breeds' }),
      Cats: makeTagData('Cats', [], { parent: 'Animals' }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () =>
      processRootTags(['Animals', 'Dogs', 'Cats'], new Set(['Dogs', 'Cats']), items),
    );

    const animalsCall = vi
      .mocked(buildGroupContent)
      .mock.calls.find((c) => c[0].tagName === 'Animals');
    expect(animalsCall?.[0].childTags).toEqual([
      { displayName: 'All dog breeds', summary: 'All dog breeds', slug: '/api/animals/dogs' },
      { displayName: 'Cats', summary: undefined, slug: '/api/animals/cats' },
    ]);
  });

  it('uses x-displayName for tag labels when summary is not set', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [petsOperation], { 'x-displayName': 'Pet Animals' }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => processRootTags(['Pets'], new Set(), items));

    expect(items[0].label).toBe('Pet Animals');
  });

  it('uses summary for tag labels when x-displayName is not set', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [petsOperation], { summary: 'Pet Animals Summary' }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => processRootTags(['Pets'], new Set(), items));

    expect(items[0].label).toBe('Pet Animals Summary');
  });

  it('prioritises summary over x-displayName when both are present', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [petsOperation], {
        summary: 'Pet Animals (from summary)',
        'x-displayName': 'Pet Animals (from x-displayName)',
      }),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => processRootTags(['Pets'], new Set(), items));

    expect(items[0].label).toBe('Pet Animals (from summary)');
  });

  it('falls back to the tag name when neither summary nor x-displayName is set', () => {
    const context = makeContext({
      Pets: makeTagData('Pets', [petsOperation]),
    });
    const items: ApiItem[] = [];

    openApiContext.run(context, () => processRootTags(['Pets'], new Set(), items));

    expect(items[0].label).toBe('Pets');
  });
});
