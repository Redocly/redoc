import { describe, expect, it } from 'vitest';

import type { ApiItem, SchemaEntry } from '../../types/store.js';

import { buildItems } from '../build.js';
import { registerSchema } from '../helpers.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';

type BuildProps = Parameters<typeof buildItems>[0];

async function serializedBuild(
  document: unknown,
  options: Record<string, unknown> = {},
): Promise<string> {
  const { items, store } = await buildItems({
    type: 'openapi',
    document,
    basePath: 'docs/api',
    options: { specType: 'openapi', downloadUrls: [], metadata: {}, ...options },
    markdownParser: markdocParser,
  } as unknown as BuildProps);
  return JSON.stringify({ items, store });
}

const adversarialTags = {
  openapi: '3.1.0',
  info: { title: 'Tags', version: '1' },
  tags: [{ name: 'Pets' }, { name: 'Orders' }, { name: 'Schemas' }],
  paths: {
    '/pets': { get: { tags: ['Pets'], responses: { '200': { description: 'ok' } } } },
    '/orders': { get: { tags: ['Orders'], responses: { '200': { description: 'ok' } } } },
  },
  components: {
    schemas: {
      Plain: { type: 'object' },
      Twice: { type: 'object', 'x-tags': ['Pets', 'Pets', 'Orders'] },
      Empty: { type: 'object', 'x-tags': [] },
      NotAList: { type: 'object', 'x-tags': 'Pets' },
      Mixed: { type: 'object', 'x-tags': [1, null, 'Orders', { name: 'Pets' }] },
      OnlyNonStrings: { type: 'object', 'x-tags': [42] },
      Unknown: { type: 'object', 'x-tags': ['Nowhere'] },
      Flag: true,
      Missing: null,
    },
  },
};

describe('schema definitions by tag', () => {
  async function schemaLabelsByGroup(options: Record<string, unknown>) {
    const { items } = await buildItems({
      type: 'openapi',
      document: structuredClone(adversarialTags),
      basePath: 'docs/api',
      options: { specType: 'openapi', downloadUrls: [], metadata: {}, ...options },
      markdownParser: markdocParser,
    } as unknown as BuildProps);
    const groups: Record<string, string[]> = {};
    for (const group of items) {
      const children = (
        'items' in group && Array.isArray(group.items) ? group.items : []
      ) as ApiItem[];
      const schemas = children.filter((item) => item.httpVerb === 'schema');
      if (schemas.length) groups[String(group.label)] = schemas.map((item) => String(item.label));
    }
    return groups;
  }

  it('lists each schema under its string x-tags once, in declaration order', async () => {
    expect(await schemaLabelsByGroup({})).toEqual({
      Pets: ['Twice'],
      Orders: ['Twice', 'Mixed'],
    });
  });

  it('puts schemas without a non-empty x-tags list under schemaDefinitionsTagName', async () => {
    expect(await schemaLabelsByGroup({ schemaDefinitionsTagName: 'Schemas' })).toEqual({
      Pets: ['Twice'],
      Orders: ['Twice', 'Mixed'],
      Schemas: ['Plain', 'Empty', 'NotAList'],
    });
  });
});

describe('work done once per build', () => {
  function documentWithTags(tagCount: number): { document: unknown; scans: () => number } {
    let scans = 0;
    const tags = Array.from({ length: tagCount }, (_, i) => `Tag${i}`);
    const schemas = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [
        `Schema${i}`,
        { type: 'object', 'x-tags': [tags[i % tagCount]] },
      ]),
    );
    const document = {
      openapi: '3.1.0',
      info: { title: 'Scan', version: '1' },
      tags: tags.map((name) => ({ name })),
      paths: {},
      components: {
        schemas: new Proxy(schemas, {
          ownKeys(target) {
            scans++;
            return Reflect.ownKeys(target);
          },
        }),
      },
    };
    return { document, scans: () => scans };
  }

  it('scans the component schemas the same number of times for 1 tag and for 40 tags', async () => {
    const counts: number[] = [];
    for (const tagCount of [1, 40]) {
      const { document, scans } = documentWithTags(tagCount);
      await serializedBuild(document, {
        schemaDefinitionsTagName: 'Schemas',
      });
      counts.push(scans());
    }
    expect(counts[1]).toBe(counts[0]);
  });

  it('hashes a schema object once per build, however often it is registered', () => {
    let reads = 0;
    const data = {
      get type() {
        reads++;
        return 'object';
      },
    };
    const schemaStore: Record<string, SchemaEntry> = {};
    const hashIndex: Record<string, string> = {};

    const first = registerSchema(schemaStore, hashIndex, { kind: 'jsonSchema', data } as never);
    const second = registerSchema(schemaStore, hashIndex, { kind: 'jsonSchema', data } as never);
    registerSchema(schemaStore, hashIndex, { id: 'named', kind: 'jsonSchema', data } as never);

    expect(second).toBe(first);
    expect(reads).toBe(1);
  });

  it('hashes a nested object by its own content when it is registered on its own', () => {
    const shared = { type: 'string' };
    const schemaStore: Record<string, SchemaEntry> = {};
    const hashIndex: Record<string, string> = {};

    const outer = registerSchema(schemaStore, hashIndex, {
      kind: 'jsonSchema',
      data: { type: 'object', properties: { a: shared, b: shared } },
    } as never);
    const alone = registerSchema(schemaStore, hashIndex, {
      kind: 'jsonSchema',
      data: shared,
    } as never);
    const copy = registerSchema(schemaStore, hashIndex, {
      kind: 'jsonSchema',
      data: { type: 'string' },
    } as never);

    expect(alone).not.toBe(outer);
    expect(copy).toBe(alone);
  });

  it('hashes an object again for a new build after it was changed in place', () => {
    const data: Record<string, unknown> = { type: 'string' };
    const firstStore: Record<string, SchemaEntry> = {};
    registerSchema(firstStore, {}, { kind: 'jsonSchema', data } as never);

    data.type = 'number';
    const schemaStore: Record<string, SchemaEntry> = {};
    const hashIndex: Record<string, string> = {};
    const changed = registerSchema(schemaStore, hashIndex, { kind: 'jsonSchema', data } as never);
    const copy = registerSchema(schemaStore, hashIndex, {
      kind: 'jsonSchema',
      data: { type: 'number' },
    } as never);

    expect(copy).toBe(changed);
  });

  it('builds a document changed in place after a build the same as a fresh copy of it', async () => {
    const body = (type: string) => ({
      content: { 'application/json': { schema: { type: 'object', properties: { v: { type } } } } },
    });
    const document = {
      openapi: '3.1.0',
      info: { title: 'Rebuild', version: '1' },
      tags: [{ name: 'A' }, { name: 'B' }],
      paths: {
        '/a': {
          post: {
            tags: ['A'],
            requestBody: body('string'),
            responses: { '200': { description: 'ok' } },
          },
        },
        '/b': {
          post: {
            tags: ['B'],
            requestBody: body('number'),
            responses: { '200': { description: 'ok' } },
          },
        },
      },
      components: { schemas: { Moved: { type: 'object', 'x-tags': ['A'] } } },
    };
    await serializedBuild(document);

    const bSchema = document.paths['/b'].post.requestBody.content['application/json'].schema;
    bSchema.properties.v.type = 'string';
    document.components.schemas.Moved['x-tags'] = ['B'];

    const fresh = structuredClone(document);
    expect(await serializedBuild(document)).toBe(await serializedBuild(fresh));
  });
});
