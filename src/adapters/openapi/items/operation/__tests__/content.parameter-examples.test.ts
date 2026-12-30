import { describe, expect, it } from 'vitest';

import type { ApiDocsOptions } from '../../../../../types/options.js';
import type {
  OpenApiBuildContext as BuildContext,
  OperationInfo,
  OpenAPIDefinition,
} from '../../../../../types/openapi.js';

import { buildItemContent } from '../content.js';
import { createOpenApiStoreContext } from '../../../resolver.js';
import { openApiContext } from '../../../buildContext.js';
import { markdocParser } from '../../../../../components/markdoc/markdocParser.js';

type ExamplesMap = Record<string, { description?: unknown }>;

const document = {
  openapi: '3.1.0',
  info: { title: 'Test', version: '1.0' },
} as OpenAPIDefinition;

function findExamplesMap(root: unknown, key: string): ExamplesMap | undefined {
  if (!root || typeof root !== 'object') return undefined;
  const { examples } = root as { examples?: ExamplesMap };
  if (examples && typeof examples === 'object' && key in examples) return examples;
  for (const child of Object.values(root)) {
    const found = findExamplesMap(child, key);
    if (found) return found;
  }
  return undefined;
}

function buildContent(parameter: Record<string, unknown>): unknown {
  const operationInfo = {
    pointer: '/paths/~1test/get',
    pathName: '/test',
    httpVerb: 'get',
    tags: ['Test'],
    parameters: [{ name: 'mode', in: 'query', schema: {}, ...parameter }],
    responses: { '200': { description: 'OK' } },
  } as unknown as OperationInfo;
  const context: BuildContext = {
    storeCtx: createOpenApiStoreContext(document),
    document,
    options: { markdownParser: markdocParser } as ApiDocsOptions,
    basePath: '/',
    downloadUrls: [],
    languages: [],
    tagsMap: new Map(),
    collectedTagOrder: [],
    schemaNamesByTag: new Map(),
    badgeTags: [],
  };

  return openApiContext.run(context, () => buildItemContent(operationInfo, '/test/op'));
}

describe('named parameter examples', () => {
  it('keeps a parsed (AST) example description, not only a string one', () => {
    const ast = markdocParser('Use `manual-review` first.');
    const content = buildContent({
      examples: {
        parsed: { description: ast, value: 'a' },
        plain: { description: 'Plain text', value: 'b' },
      },
    });

    const examples = findExamplesMap(content, 'parsed');
    expect(examples?.parsed.description).toBe(ast);
    expect(examples?.plain.description).toBe('Plain text');
  });

  it('keeps structured values as they are and a null value as text', () => {
    const content = buildContent({
      examples: { object: { value: { a: [1] } }, list: { value: [1, 2] }, unset: { value: null } },
    });

    expect(findExamplesMap(content, 'object')).toEqual({
      object: { value: { a: [1] } },
      list: { value: [1, 2] },
      unset: { value: 'null' },
    });
  });

  it('keeps an empty object and an empty array as text, so the example is not blank', () => {
    const content = buildContent({ examples: { object: { value: {} }, list: { value: [] } } });

    expect(findExamplesMap(content, 'object')).toEqual({
      object: { value: '{}' },
      list: { value: '[]' },
    });
  });
});
