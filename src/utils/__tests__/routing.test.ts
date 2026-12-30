import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as yaml from 'js-yaml';
import { describe, it, expect, beforeAll } from 'vitest';

import type { ApiItem } from '../../types/store.js';
import type { RawApiDocsOptions } from '../../types/options.js';
import type { OpenAPIDefinition } from '../../types/openapi.js';
import type { RouteItem, TagWithItems } from '../routing.js';

import { buildItems } from '../../adapters/build.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';
import {
  buildApiDocsRouteIndex,
  buildRouteIndex,
  buildTopLevelEntries,
  buildEagerSlugs,
  collectRoutesRecursively,
  resolveRouteByPathname,
  resolveShownRoute,
} from '../routing.js';
import {
  makeContent,
  makeGroupContent,
  makeLinkItem,
  makeGroupItem,
  makeGroupWithoutLink,
  makeSeparatorItem,
} from './routing.utils.js';

function routesAndTags(items: ApiItem[]): {
  allRoutes: RouteItem[];
  tagsWithItems: TagWithItems[];
} {
  const index = buildApiDocsRouteIndex(items);
  return {
    allRoutes: index.allRoutes,
    tagsWithItems: index.tags.flatMap((tag) => index.tagByPath.get(tag.path) ?? []),
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let apiItems: ApiItem[] = [];

beforeAll(async () => {
  const yamlContent = readFileSync(resolve(__dirname, '__fixtures__/openapi-3-1.yaml'), 'utf-8');
  const document = yaml.load(yamlContent) as OpenAPIDefinition;

  const options: RawApiDocsOptions = {
    specType: 'openapi',
    downloadUrls: [{ url: './spec/openapi-3-1.yaml' }],
    metadata: {},
  };

  const { items } = await buildItems({
    type: 'openapi',
    document,
    basePath: '/',
    options,
    markdownParser: markdocParser,
  });
  apiItems = items;
});

describe('buildApiDocsRouteIndex: routes and tags', () => {
  describe('link items', () => {
    it('should add a link item to allRoutes', () => {
      const { allRoutes } = routesAndTags([makeLinkItem('/ops/list', 'List')]);
      expect(allRoutes).toHaveLength(1);
      expect(allRoutes[0].path).toBe('/ops/list');
      expect(allRoutes[0].label).toBe('List');
    });

    it('should not add a link item to tagsWithItems', () => {
      const { tagsWithItems } = routesAndTags([makeLinkItem('/ops/list', 'List')]);
      expect(tagsWithItems).toHaveLength(0);
    });

    it('should preserve badge and deprecated fields from link items', () => {
      const badge = { name: 'GET', color: 'blue' };
      const item: ApiItem = {
        type: 'link',
        link: '/ops/get',
        label: 'Get',
        routeSlug: '/ops/get',
        content: makeContent(),
        badges: [badge],
        deprecated: true,
      };
      const { allRoutes } = routesAndTags([item]);
      expect(allRoutes[0].badges).toEqual([badge]);
      expect(allRoutes[0].deprecated).toBe(true);
    });
  });

  describe('group items with link', () => {
    it('should add a group with non-null content to tagsWithItems when there is no parentTag', () => {
      const { allRoutes, tagsWithItems } = routesAndTags([
        makeGroupItem('/pets', 'Pets', [], makeGroupContent()),
      ]);
      expect(allRoutes).toHaveLength(1);
      expect(allRoutes[0].path).toBe('/pets');
      expect(tagsWithItems).toHaveLength(1);
      expect(tagsWithItems[0].tag.path).toBe('/pets');
    });

    it('should not add a group with null content to tagsWithItems', () => {
      const { allRoutes, tagsWithItems } = routesAndTags([
        makeGroupItem('/section/intro', 'Intro', [], null),
      ]);
      expect(allRoutes).toHaveLength(1);
      expect(tagsWithItems).toHaveLength(0);
    });

    it('should add a nested group to its parent tag items instead of the top-level tags', () => {
      const { tagsWithItems } = routesAndTags([
        makeGroupItem('/parent', 'Parent', [
          makeGroupItem('/parent/sub', 'Sub', [], makeGroupContent()),
        ]),
      ]);

      expect(tagsWithItems.map((t) => t.tag.path)).toEqual(['/parent']);
      expect(tagsWithItems[0].items.map((r) => r.path)).toEqual(['/parent/sub']);
    });

    it('should map an item under a sub-group to the sub-group tag', () => {
      const index = buildApiDocsRouteIndex([
        makeGroupItem('/parent', 'Parent', [
          makeGroupItem('/parent/sub', 'Sub', [makeLinkItem('/parent/sub/op', 'Op')]),
        ]),
      ]);

      expect(index.itemToParentTag.get('/parent/sub/op')?.tag.path).toBe('/parent/sub');
      expect(index.itemToParentTag.get('/parent/sub')?.tag.path).toBe('/parent');
    });

    it('should recursively collect child link items into the group tag', () => {
      const children: ApiItem[] = [
        makeLinkItem('/pets/list', 'List Pets'),
        makeLinkItem('/pets/create', 'Create Pet'),
      ];
      const { allRoutes, tagsWithItems } = routesAndTags([
        makeGroupItem('/pets', 'Pets', children),
      ]);

      expect(allRoutes).toHaveLength(3);
      expect(tagsWithItems[0].items).toHaveLength(2);
      expect(tagsWithItems[0].items.map((r) => r.path)).toEqual(['/pets/list', '/pets/create']);
    });

    it('should use routeSlug as route path when available', () => {
      const item: ApiItem = {
        type: 'link',
        link: '/ops/list',
        label: 'List',
        routeSlug: '/custom-slug/list',
        content: makeContent(),
      };
      const { allRoutes } = routesAndTags([item]);
      expect(allRoutes[0].path).toBe('/custom-slug/list');
    });

    it('should decode other percent-encoded characters in routeSlug', () => {
      const item: ApiItem = {
        type: 'link',
        link: '/ops/caf%C3%A9',
        label: 'Café',
        routeSlug: '/ops/caf%C3%A9',
        content: makeContent(),
      };
      const { allRoutes } = routesAndTags([item]);
      expect(allRoutes[0].path).toBe('/ops/café');
    });
  });

  describe('group items without link', () => {
    it('should not add a route for a group without a link', () => {
      const { allRoutes } = routesAndTags([makeGroupWithoutLink('Unlinkable Group')]);
      expect(allRoutes).toHaveLength(0);
    });

    it('should pass child items through to the enclosing tag', () => {
      const { allRoutes, tagsWithItems } = routesAndTags([
        makeGroupItem('/parent', 'Parent', [
          makeGroupWithoutLink('Wrapper', [
            makeLinkItem('/parent/child-a', 'Child A'),
            makeLinkItem('/parent/child-b', 'Child B'),
          ]),
        ]),
      ]);

      expect(allRoutes).toHaveLength(3);
      expect(tagsWithItems[0].items.map((r) => r.path)).toEqual([
        '/parent/child-a',
        '/parent/child-b',
      ]);
    });

    it('should hoist top-level children of a linkless group into tagsWithItems', () => {
      const { tagsWithItems } = routesAndTags([
        makeGroupWithoutLink('Wrapper', [
          makeGroupItem('/dogs', 'Dogs'),
          makeGroupItem('/cats', 'Cats'),
        ]),
      ]);
      expect(tagsWithItems.map((t) => t.tag.path)).toEqual(['/dogs', '/cats']);
    });
  });

  describe('separator items', () => {
    it('should ignore separators that have no items', () => {
      const { allRoutes, tagsWithItems } = routesAndTags([makeSeparatorItem()]);
      expect(allRoutes).toHaveLength(0);
      expect(tagsWithItems).toHaveLength(0);
    });

    it('should recursively process separator child items with the same parentTag', () => {
      const { allRoutes, tagsWithItems } = routesAndTags([
        makeSeparatorItem([makeGroupItem('/dogs', 'Dogs'), makeGroupItem('/cats', 'Cats')]),
      ]);
      expect(allRoutes).toHaveLength(2);
      expect(tagsWithItems.map((t) => t.tag.path)).toEqual(['/dogs', '/cats']);
    });
  });

  describe('complex nested structures', () => {
    it('should collect a realistic multi-group hierarchy', () => {
      const items: ApiItem[] = [
        makeLinkItem('/', 'Overview'),
        makeSeparatorItem([makeGroupItem('/pets', 'Pets', [makeLinkItem('/pets/list', 'List')])]),
        makeSeparatorItem([
          makeGroupItem('/orders', 'Orders', [makeLinkItem('/orders/list', 'List')]),
        ]),
      ];

      const { allRoutes, tagsWithItems } = routesAndTags(items);

      expect(allRoutes.map((r) => r.path)).toEqual([
        '/',
        '/pets',
        '/pets/list',
        '/orders',
        '/orders/list',
      ]);
      expect(tagsWithItems).toHaveLength(2);
      expect(tagsWithItems[0].tag.path).toBe('/pets');
      expect(tagsWithItems[0].items.map((r) => r.path)).toEqual(['/pets/list']);
      expect(tagsWithItems[1].tag.path).toBe('/orders');
    });

    it('should preserve insertion order across mixed item types', () => {
      const items: ApiItem[] = [
        makeLinkItem('/', 'Overview'),
        makeGroupItem('/alpha', 'Alpha', [makeLinkItem('/alpha/a1', 'A1')]),
        makeGroupWithoutLink('Phantom', [makeGroupItem('/beta', 'Beta')]),
        makeGroupItem('/gamma', 'Gamma', []),
      ];

      const { allRoutes, tagsWithItems } = routesAndTags(items);

      expect(allRoutes.map((r) => r.path)).toEqual(['/', '/alpha', '/alpha/a1', '/beta', '/gamma']);
      expect(tagsWithItems.map((t) => t.tag.path)).toEqual(['/alpha', '/beta', '/gamma']);
    });
  });

  describe('with items built from openapi-3-1.yaml', () => {
    it('should produce the expected top-level tags from openapi-3-1.yaml', () => {
      const { tagsWithItems } = routesAndTags(apiItems);
      const tagPaths = tagsWithItems.map((t) => t.tag.path);

      expect(tagPaths).toContain('/menu');
      expect(tagPaths).toContain('/cafe');
      expect(tagPaths).toContain('/customer');
      expect(tagPaths).toContain('/menu_model');
      expect(tagPaths).toContain('/cafe_model');
    });

    it('should not include section groups (null content) in tagsWithItems', () => {
      const { tagsWithItems } = routesAndTags(apiItems);
      const tagPaths = tagsWithItems.map((t) => t.tag.path);

      // Section groups (null content) must be excluded; no tag path should be a section path.
      expect(tagPaths.some((p) => p.includes('/section/'))).toBe(false);
    });

    it('should associate child items with their parent tag', () => {
      const { tagsWithItems } = routesAndTags(apiItems);
      const menuTag = tagsWithItems.find((t) => t.tag.path === '/menu');

      expect(menuTag).toBeDefined();
      expect(menuTag?.items.length).toBeGreaterThan(0);

      for (const item of menuTag?.items ?? []) {
        expect(item.path.startsWith('/menu')).toBe(true);
      }
    });
  });
});

describe('buildApiDocsRouteIndex: lookup maps', () => {
  it('routes each tag whose name slugifies like another tag to its own operations', async () => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'Demo', version: '1.0.0' },
      tags: [{ name: 'demo数据' }, { name: 'demo数据备份' }],
      paths: {
        '/demo-data': {
          get: {
            tags: ['demo数据'],
            operationId: 'listData',
            responses: { '200': { description: 'ok' } },
          },
        },
        '/demo-data-backup': {
          get: {
            tags: ['demo数据备份'],
            operationId: 'listBackups',
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    } as OpenAPIDefinition;
    const { items } = await buildItems({
      type: 'openapi',
      document,
      basePath: '/',
      options: { specType: 'openapi', downloadUrls: [], metadata: {} },
      markdownParser: markdocParser,
    });
    const maps = buildApiDocsRouteIndex(items);

    expect(maps.tags.map((t) => [t.label, t.path])).toEqual([
      ['demo数据', '/demo'],
      ['demo数据备份', '/demo-1'],
    ]);
    expect(maps.tagByPath.get('/demo')?.items.map((i) => i.path)).toEqual(['/demo/listdata']);
    expect(maps.tagByPath.get('/demo-1')?.items.map((i) => i.path)).toEqual([
      '/demo-1/listbackups',
    ]);
    expect(maps.itemToParentTag.get('/demo/listdata')?.tag.path).toBe('/demo');
  });

  it('should return an empty index for no items', () => {
    const maps = buildApiDocsRouteIndex([]);
    expect(maps.allRoutes).toHaveLength(0);
    expect(maps.tagByPath.size).toBe(0);
    expect(maps.itemToParentTag.size).toBe(0);
    expect(maps.routeIndexByPath.size).toBe(0);
    expect(maps.rootPage).toBeUndefined();
    expect(maps.tags).toHaveLength(0);
  });

  describe('routeIndexByPath', () => {
    it('should map each route path to its index in allRoutes', () => {
      const maps = buildApiDocsRouteIndex([
        makeLinkItem('/', 'Overview'),
        makeLinkItem('/pets', 'Pets'),
        makeLinkItem('/orders', 'Orders'),
      ]);

      expect(maps.routeIndexByPath.get('/')).toBe(0);
      expect(maps.routeIndexByPath.get('/pets')).toBe(1);
      expect(maps.routeIndexByPath.get('/orders')).toBe(2);
      expect(maps.routeIndexByPath.size).toBe(3);
    });

    it('should also index the decoded form of a path that is still percent-encoded', () => {
      const maps = buildApiDocsRouteIndex([makeLinkItem('/pets/%25C3%25A9l%25C3%25A8ve', 'Eleve')]);

      expect(maps.routeIndexByPath.get('/pets/%c3%a9l%c3%a8ve')).toBe(0);
      expect(maps.routeIndexByPath.get('/pets/élève')).toBe(0);
    });
  });

  it('keeps the deprecated collect-and-build pair equal to the one call', () => {
    const items: ApiItem[] = [
      makeLinkItem('/', 'Overview'),
      makeGroupItem('/pets', 'Pets', [
        makeGroupItem('/pets/sub', 'Sub', [makeLinkItem('/pets/sub/op', 'Op')]),
      ]),
    ];
    const allRoutes: RouteItem[] = [];
    const tagsWithItems: TagWithItems[] = [];
    const allTagsWithItems: TagWithItems[] = [];
    collectRoutesRecursively({
      apiItems: items,
      allRoutes,
      tagsWithItems,
      parentTag: null,
      allTagsWithItems,
    });

    expect(buildRouteIndex(allRoutes, tagsWithItems, '/', allTagsWithItems)).toEqual(
      buildApiDocsRouteIndex(items),
    );
  });

  describe('integration', () => {
    it('should build consistent maps from a realistic item tree', () => {
      const items: ApiItem[] = [
        makeLinkItem('/', 'Overview'),
        makeGroupItem('/pets', 'Pets', [
          makeLinkItem('/pets/list', 'List Pets'),
          makeLinkItem('/pets/create', 'Create Pet'),
        ]),
        makeGroupItem('/orders', 'Orders', [makeLinkItem('/orders/list', 'List Orders')]),
      ];

      const maps = buildApiDocsRouteIndex(items);

      expect(maps.rootPage?.path).toBe('/');
      expect(maps.tags.map((t) => t.path)).toEqual(['/pets', '/orders']);
      expect(maps.tagByPath.has('/pets')).toBe(true);
      expect(maps.tagByPath.has('/orders')).toBe(true);
      expect(maps.itemToParentTag.get('/pets/list')?.tag.path).toBe('/pets');
      expect(maps.itemToParentTag.get('/pets/create')?.tag.path).toBe('/pets');
      expect(maps.itemToParentTag.get('/orders/list')?.tag.path).toBe('/orders');
    });

    it('should decode %5C and %5c backslash routeSlugs to the same literal path, findable in routeIndexByPath', () => {
      const itemWithUppercase: ApiItem = {
        type: 'link',
        link: '/menu/op%5Cwith-backslash',
        label: 'Op',
        routeSlug: '/menu/op%5Cwith-backslash',
        content: makeContent(),
      };
      const itemWithLowercase: ApiItem = {
        type: 'link',
        link: '/menu/op%5cwith-backslash',
        label: 'Op',
        routeSlug: '/menu/op%5cwith-backslash',
        content: makeContent(),
      };

      for (const item of [itemWithUppercase, itemWithLowercase]) {
        const maps = buildApiDocsRouteIndex([item]);
        expect(maps.allRoutes[0].path).toBe('/menu/op\\with-backslash');
        expect(maps.routeIndexByPath.get('/menu/op\\with-backslash')).toBe(0);
      }
    });

    it('should build correct maps from items generated from openapi-3-1.yaml', () => {
      const maps = buildApiDocsRouteIndex(apiItems);

      expect(maps.rootPage?.path).toBe('/');
      expect(maps.tags.length).toBeGreaterThan(0);

      for (const tag of maps.tags) {
        const tagData = maps.tagByPath.get(tag.path);
        expect(tagData?.tag).toBe(tag);
        for (const item of tagData?.items ?? []) {
          expect(maps.itemToParentTag.get(item.path)).toBe(tagData);
        }
      }
      maps.allRoutes.forEach((route, i) => {
        expect(maps.routeIndexByPath.get(route.path)).toBe(i);
      });
    });
  });
});

describe('resolveRouteByPathname', () => {
  const routeIndex = buildApiDocsRouteIndex([
    makeLinkItem('/docs/dev-docs/api', 'API'),
    makeLinkItem('/docs/dev-docs/api/operations/get-store', 'Get store'),
  ]);
  const [root, op] = routeIndex.allRoutes;

  it('matches an exact route path', () => {
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/operations/get-store')).toBe(op);
  });

  it('resolves the API index document to the root page', () => {
    // The API is referenced by its `output:` index path (e.g. from a sidebar
    // href); it must land on the API root, not "page not found".
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/index.yaml')).toBe(root);
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/index.json')).toBe(root);
  });

  it('resolves the index path without an extension to the root page', () => {
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/index')).toBe(root);
  });

  it('is case-insensitive for the index document', () => {
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/INDEX.yaml')).toBe(root);
  });

  it('returns undefined for a genuinely unknown path', () => {
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/nope')).toBeUndefined();
  });

  it('ignores a trailing slash', () => {
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/')).toBe(root);
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/operations/get-store/')).toBe(op);
  });

  it('resolves the index.html page to the root page', () => {
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/index.html')).toBe(root);
  });

  it('prefers an exact route that ends with a slash', () => {
    const index = buildApiDocsRouteIndex([
      makeLinkItem('/docs/', 'Docs'),
      makeLinkItem('/docs', 'Docs'),
    ]);
    expect(resolveRouteByPathname(index, '/docs/')).toBe(index.allRoutes[0]);
  });

  it('opens the route of each AsyncAPI channel whose name ends with a slash', async () => {
    const channels = {
      'cafe/start/': { subscribe: { operationId: 'start', message: {} } },
      'A/b': { subscribe: { operationId: 'plain', message: {} } },
      'a/b/': { subscribe: { operationId: 'slash', message: {} } },
      '/': { subscribe: { operationId: 'root', message: {} } },
    };
    const { items } = await buildItems({
      type: 'asyncapi',
      document: { asyncapi: '2.6.0', info: { title: 'Cafe', version: '1' }, channels },
      basePath: '/docs',
      options: { specType: 'asyncapi', metadata: {} },
      markdownParser: markdocParser,
    } as unknown as Parameters<typeof buildItems>[0]);
    const index = buildApiDocsRouteIndex(items);
    const labelAt = (path: string) => resolveRouteByPathname(index, `/docs/channels${path}`)?.label;

    expect(labelAt('/cafe/start')).toBe('cafe/start/');
    expect(labelAt('/cafe/start/')).toBe('cafe/start/');
    expect(labelAt('/a/b')).toBe('A/b');
    expect(labelAt('/a/b-1')).toBe('a/b/');
    expect(labelAt('')).toBe('/');
  });

  it('returns undefined for an unknown path with a trailing slash', () => {
    expect(resolveRouteByPathname(routeIndex, '/docs/dev-docs/api/nope/')).toBeUndefined();
  });
});

describe('buildTopLevelEntries', () => {
  const indexFromItems = buildApiDocsRouteIndex;

  it('promotes each top-level tag to an entry and skips its items (they render inside it)', () => {
    const index = indexFromItems([
      makeLinkItem('/', 'Overview'),
      makeGroupItem('/pets', 'Pets', [
        makeLinkItem('/pets/list', 'List'),
        makeLinkItem('/pets/create', 'Create'),
      ]),
    ]);

    const entries = buildTopLevelEntries(index);

    // The overview link and the Pets tag are top-level; the two ops are not.
    expect(entries.map((e) => e.sectionId)).toEqual(['/', '/pets']);
    const pets = entries.find((e) => e.sectionId === '/pets');
    expect(pets?.children.map((c) => c.path)).toEqual(['/pets/list', '/pets/create']);
  });

  it('skips section-pointer routes (null content) and nested items from the top level', () => {
    const index = indexFromItems([
      makeLinkItem('/', 'Overview'),
      // A section pointer: a link whose body lives inside another page.
      makeLinkItem('/#intro', 'Intro', null),
      makeGroupItem('/pets', 'Pets', [makeLinkItem('/pets/list', 'List')]),
    ]);

    const entries = buildTopLevelEntries(index);

    expect(entries.map((e) => e.sectionId)).toEqual(['/', '/pets']);
    expect(entries.some((e) => e.sectionId === '/#intro')).toBe(false);
  });

  it('flattens an AsyncAPI group -> channel(ITEM) -> operations, gating the ops by the group', () => {
    const index = indexFromItems([
      makeGroupItem('/messaging', 'Messaging', [
        // A channel is a group with ITEM content, holding its operations.
        makeGroupItem(
          '/messaging/ratings',
          'Ratings',
          [
            makeLinkItem('/messaging/ratings/publish', 'Publish'),
            makeLinkItem('/messaging/ratings/receive', 'Receive'),
          ],
          makeContent(),
        ),
      ]),
    ]);

    const entries = buildTopLevelEntries(index);

    expect(entries.map((e) => e.sectionId)).toEqual(['/messaging']);
    const messaging = entries[0];
    // Channel + both operations are flattened into the group in source order.
    expect(messaging.children.map((c) => c.path)).toEqual([
      '/messaging/ratings',
      '/messaging/ratings/publish',
      '/messaging/ratings/receive',
    ]);
    // Because the channel is an ITEM, its operations inherit the channel's own
    // gate (the parent group), so they render whenever the group is in scope.
    expect(messaging.children.map((c) => c.gatePath)).toEqual([
      '/messaging',
      '/messaging',
      '/messaging',
    ]);
  });

  it('keeps every repeated path and gives each entry and each child a key unique among its siblings', () => {
    const subGroup = () =>
      makeGroupItem('/processes/sub', 'Sub', [makeLinkItem('/processes/sub/op', 'Op')]);
    const processes = () =>
      makeGroupItem('/processes', 'Processes', [
        makeLinkItem('/processes/get', 'Get'),
        makeLinkItem('/processes/get', 'Get'),
        subGroup(),
        subGroup(),
      ]);
    const index = indexFromItems([
      makeLinkItem('/', 'Overview'),
      processes(),
      makeGroupItem('/orders', 'Orders', [makeLinkItem('/orders/list', 'List')]),
      processes(),
    ]);

    const entries = buildTopLevelEntries(index);

    expect(entries.map((e) => e.path)).toEqual(['/', '/processes', '/orders', '/processes']);
    expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
    for (const entry of entries) {
      expect(new Set(entry.children.map((c) => c.key)).size).toBe(entry.children.length);
    }
    expect(entries[1].children.map((c) => c.path)).toEqual([
      '/processes/get',
      '/processes/get',
      '/processes/sub',
      '/processes/sub/op',
      '/processes/sub',
      '/processes/sub/op',
    ]);
  });

  it('gates a nested GROUP sub-tag’s items by the sub-tag itself, not the parent', () => {
    const index = indexFromItems([
      makeGroupItem('/parent', 'Parent', [
        // A nested GROUP sub-tag (default group content) with its own items.
        makeGroupItem('/parent/child', 'Child', [makeLinkItem('/parent/child/op', 'Op')]),
      ]),
    ]);

    const [parent] = buildTopLevelEntries(index);

    expect(parent.children.map((c) => c.path)).toEqual(['/parent/child', '/parent/child/op']);
    // The sub-tag itself is gated by the parent group; its item is gated by the
    // sub-tag (a GROUP hub gates its own descendants).
    expect(parent.children.map((c) => c.gatePath)).toEqual(['/parent', '/parent/child']);
  });
});

describe('buildEagerSlugs', () => {
  const indexFromItems = buildApiDocsRouteIndex;

  it('returns an empty set when there is no active route', () => {
    const index = indexFromItems([makeLinkItem('/', 'Overview')]);
    expect(buildEagerSlugs(undefined, index).size).toBe(0);
  });

  it('eager-mounts an active operation on its own', () => {
    const index = indexFromItems([
      makeLinkItem('/', 'Overview'),
      makeGroupItem('/pets', 'Pets', [makeLinkItem('/pets/list', 'List')]),
    ]);
    const active = resolveRouteByPathname(index, '/pets/list');

    expect([...buildEagerSlugs(active, index)]).toEqual(['/pets/list']);
  });

  it('eager-mounts an active tag AND its first renderable child', () => {
    const index = indexFromItems([
      makeLinkItem('/', 'Overview'),
      makeGroupItem('/pets', 'Pets', [
        makeLinkItem('/pets/list', 'List'),
        makeLinkItem('/pets/create', 'Create'),
      ]),
    ]);
    const active = resolveRouteByPathname(index, '/pets');

    expect([...buildEagerSlugs(active, index)].sort()).toEqual(['/pets', '/pets/list']);
  });

  it('eager-mounts the root page for a section-pointer route (null content)', () => {
    const index = indexFromItems([
      makeLinkItem('/', 'Overview'),
      makeLinkItem('/#intro', 'Intro', null),
    ]);
    const active = resolveRouteByPathname(index, '/#intro');

    expect([...buildEagerSlugs(active, index)]).toEqual(['/']);
  });
});

describe('resolveShownRoute', () => {
  const items = [makeLinkItem('/api', 'Overview'), makeLinkItem('/api/pets', 'Pets')];

  it('returns the route of the pathname while the overview shows', () => {
    const index = buildApiDocsRouteIndex(items);

    expect(resolveShownRoute(index, '/api')?.path).toBe('/api');
  });

  it('returns the landing page at the base path only', () => {
    const index = buildApiDocsRouteIndex(items);
    index.landingPage = index.allRoutes[1];

    expect(resolveShownRoute(index, '/api')?.path).toBe('/api/pets');
    expect(resolveShownRoute(index, '/api/index.yaml')?.path).toBe('/api/pets');
    expect(resolveShownRoute(index, '/api/pets')?.path).toBe('/api/pets');
    expect(resolveShownRoute(index, '/api/missing')).toBeUndefined();
    expect(buildTopLevelEntries(index).map((entry) => entry.path)).toEqual(['/api/pets']);
  });
});
