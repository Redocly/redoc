import { describe, expect, it, vi } from 'vitest';

import type { ApiItem, ApiStore } from '../../../types/store.js';
import type { DescriptionFormatter } from '../indexer/context.js';
import type * as StringModule from '../../../utils/string.js';

import { buildItems } from '../../../adapters/build.js';
import { extractFullText } from '../../../adapters/utils/markdoc.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { resolveSpec } from '../../../utils/resolveSpec.js';
import { ApiDocsSearchIndexer } from '../indexer/index.js';

type IndexerClass = typeof ApiDocsSearchIndexer;
type Prepared = { items: ApiItem[]; store: ApiStore; document?: Record<string, unknown> };

async function prepare(text: string): Promise<Prepared> {
  const { type, document } = await resolveSpec({ spec: text, skipBundle: false });
  const { items, store } = await buildItems({
    type,
    document,
    basePath: '/api',
    options: { specType: type, downloadUrls: [], metadata: {} },
    markdownParser: markdocParser,
  } as never);
  return {
    items,
    store,
    document: type === 'graphql' ? undefined : (document as Record<string, unknown>),
  };
}

describe('work done once per indexer', () => {
  function sharedFieldSpec(description: string): string {
    const body = {
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Shared' } } },
    };
    return JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'Shared', version: '1' },
      paths: Object.fromEntries(
        ['/a', '/b', '/c'].map((path) => [
          path,
          { post: { requestBody: body, responses: { '200': { description: 'ok', ...body } } } },
        ]),
      ),
      components: {
        schemas: {
          Shared: { type: 'object', properties: { field: { type: 'string', description } } },
        },
      },
    });
  }

  function countingFormatter(): { format: DescriptionFormatter; calls: Map<unknown, number> } {
    const calls = new Map<unknown, number>();
    const format: DescriptionFormatter = (desc) => {
      calls.set(desc, (calls.get(desc) ?? 0) + 1);
      return extractFullText(desc);
    };
    return { format, calls };
  }

  function fieldRows(prepared: Prepared, format: DescriptionFormatter) {
    const indexer = new ApiDocsSearchIndexer({
      basePath: '/api',
      ...prepared,
      formatDescription: format,
    });
    return [...indexer.documents(prepared.items)]
      .flatMap((doc) => doc.parameters ?? [])
      .filter((row) => row.name === 'field');
  }

  it('formats a description string once per indexer, however many fields carry it', async () => {
    const { format, calls } = countingFormatter();
    const rows = fieldRows(await prepare(sharedFieldSpec('Shared **field** words')), format);

    expect(rows.length).toBe(6);
    expect(rows.every((row) => row.description === 'Shared field words')).toBe(true);
    expect(calls.get('Shared **field** words')).toBe(1);
  });

  it('formats every string again in a second indexer over a changed description', async () => {
    const first = countingFormatter();
    fieldRows(await prepare(sharedFieldSpec('Shared **field** words')), first.format);

    const second = countingFormatter();
    const changed = await prepare(sharedFieldSpec('Changed **field** words'));
    const rows = fieldRows(changed, second.format);

    expect(rows.map((row) => row.description)).toEqual(Array(6).fill('Changed field words'));
    expect(second.calls.get('Changed **field** words')).toBe(1);
    expect(second.calls.get('ok')).toBe(1);
  });
});

describe('field deep links', () => {
  function fieldsSpec(operationId: string, fieldCount: number): string {
    const properties = Object.fromEntries(
      Array.from({ length: fieldCount }, (_, i) => [`Field${i}`, { type: 'string' }]),
    );
    const body = { content: { 'application/json': { schema: { type: 'object', properties } } } };
    return JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'Links', version: '1' },
      paths: {
        '/a': {
          post: {
            operationId,
            requestBody: body,
            responses: { '200': { description: 'ok', ...body } },
          },
        },
      },
    });
  }

  function fieldLinks(Indexer: IndexerClass, prepared: Prepared): string[] {
    return [...new Indexer({ basePath: '/api', ...prepared }).documents(prepared.items)]
      .flatMap((doc) => doc.parameters ?? [])
      .filter((row) => String(row.name).startsWith('Field'))
      .map((row) => row.deepLink ?? '');
  }

  it('builds the slug part once per page, however many fields the page has', async () => {
    let calls = 0;
    vi.resetModules();
    vi.doMock('../../../utils/string.js', async (importOriginal) => {
      const original = await importOriginal<typeof StringModule>();
      return {
        ...original,
        encodeBackSlashes: (value: string) => {
          calls++;
          return original.encodeBackSlashes(value);
        },
      };
    });
    const Indexer = (await import('../indexer/index.js')).ApiDocsSearchIndexer;
    vi.doUnmock('../../../utils/string.js');
    vi.resetModules();

    const counts: number[] = [];
    for (const fieldCount of [3, 30]) {
      const prepared = await prepare(fieldsSpec('placeOrder', fieldCount));
      calls = 0;
      expect(fieldLinks(Indexer, prepared)).toHaveLength(fieldCount * 2);
      counts.push(calls);
    }
    expect(counts[1]).toBe(counts[0]);
  });

  it('links the fields of a second indexer to its own page after the operation was renamed', async () => {
    fieldLinks(ApiDocsSearchIndexer, await prepare(fieldsSpec('placeOrder', 3)));
    const links = fieldLinks(ApiDocsSearchIndexer, await prepare(fieldsSpec('submitOrder', 3)));

    expect(links).toHaveLength(6);
    expect(links.every((link) => link.startsWith('/other/submitorder#other/submitorder/t='))).toBe(
      true,
    );
  });
});
