import { describe, expect, it } from 'vitest';

import type { ApiDocsOptions } from '../../../../../types/options.js';
import type {
  OpenApiBuildContext,
  OpenAPIDefinition,
  OperationInfo,
} from '../../../../../types/openapi.js';
import type {
  CodeSamplePanelItem,
  ContainerNode,
  ExamplesNode,
  ItemContentNode,
  MediaTypeContent,
} from '../../../../../types/content.js';

import { nodeTypes, panelKind } from '../../../../../types/common.js';
import { buildItemContent } from '../content.js';
import { createOpenApiStoreContext } from '../../../resolver.js';
import { openApiContext } from '../../../buildContext.js';
import { markdocParser } from '../../../../../components/markdoc/markdocParser.js';

const document: Record<string, unknown> = {
  openapi: '3.2.0',
  info: { title: 'Test', version: '1.0' },
  components: {
    schemas: {
      Hidden: { type: 'object', properties: { secret: { type: 'string' } } },
    },
  },
};

const placeholder = { type: 'object', title: 'Hidden' };

function build(operation: Partial<OperationInfo>, ignore: string[] = []) {
  const storeCtx = createOpenApiStoreContext(document, new Set(ignore));
  const context: OpenApiBuildContext = {
    storeCtx,
    document: document as OpenAPIDefinition,
    options: { markdownParser: markdocParser } as unknown as ApiDocsOptions,
    basePath: '/',
    tagsMap: new Map(),
    collectedTagOrder: [],
    schemaNamesByTag: new Map(),
    badgeTags: [],
    processContent: true,
  };
  const content = openApiContext.run(context, () =>
    buildItemContent(
      {
        pointer: '/paths/~1pets/post',
        pathName: '/pets',
        httpVerb: 'post',
        tags: [],
        isWebhook: false,
        isAdditionalOperation: false,
        ...operation,
      },
      '/op',
    ),
  );
  return { content, storeCtx };
}

type Content = ReturnType<typeof build>['content'];

function nodes(content: Content) {
  return content.children.flatMap((section) => (section as ContainerNode).children ?? []);
}

function panelItems(content: Content) {
  return content.children.flatMap((section) =>
    ((section as ContainerNode).panels ?? []).flatMap((panel) => (panel as ExamplesNode).children),
  );
}

function bodyNode(content: Content) {
  return nodes(content).find(
    (n) => n.nodeType === nodeTypes.ITEM && n.variant === 'body',
  ) as ItemContentNode;
}

function codeSamplePanel(content: Content) {
  return panelItems(content).find((p) => p.kind === panelKind.CODE_SAMPLE) as CodeSamplePanelItem;
}

function callbackParts(content: Content) {
  const callback = nodes(content).find(
    (n) => n.nodeType === nodeTypes.ITEM && n.variant === 'callback',
  ) as ItemContentNode;
  const body = callback.callback?.contentChildren?.find(
    (n) => n.nodeType === nodeTypes.ITEM && n.variant === 'body',
  ) as ItemContentNode;
  const panel = panelItems(content).find((p) => p.kind === panelKind.CALLBACK_PAYLOAD) as {
    mediaTypeSchemas?: Record<string, MediaTypeContent>;
  };
  return { body, panel };
}

function idsOf(entries: Record<string, MediaTypeContent> | undefined) {
  return Object.fromEntries(
    Object.entries(entries ?? {}).map(([mt, { schemaId, exampleIds }]) => [
      mt,
      { schemaId, exampleIds },
    ]),
  );
}

function withCallback(requestBody: unknown) {
  return {
    callbacks: [
      {
        name: 'onEvent',
        operations: [{ httpVerb: 'post', pathName: '{$request.body#/url}', requestBody }],
      },
    ],
  } as Partial<OperationInfo>;
}

describe('media-type content registration', () => {
  it('gives the code-sample source the same schema and example ids as the body node', () => {
    const { content, storeCtx } = build({
      requestBody: {
        content: {
          'application/json': {
            schema: { type: 'object', properties: { name: { type: 'string' } } },
            examples: { rex: { value: { name: 'Rex' } } },
          },
          'application/x-ndjson': {
            itemSchema: { type: 'object', properties: { id: { type: 'integer' } } },
          },
        },
      },
    });

    const body = bodyNode(content);
    expect(idsOf(codeSamplePanel(content).source?.requestBody)).toEqual(
      idsOf(body.mediaTypeSchemas),
    );
    expect(Object.keys(storeCtx.schemaStore)).toHaveLength(2);
  });

  it('gives the code-sample source the deep-policy schema of the body node', () => {
    const { content, storeCtx } = build(
      {
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { x: { $ref: '#/components/schemas/Hidden' } },
              },
            },
          },
        },
      },
      ['Hidden'],
    );

    const schemaId = codeSamplePanel(content).source?.requestBody?.['application/json']?.schemaId;
    expect(schemaId).toBe(bodyNode(content).mediaTypeSchemas?.['application/json']?.schemaId);
    expect(storeCtx.schemaStore[schemaId ?? '']?.data).toEqual({
      type: 'object',
      properties: { x: placeholder },
    });
  });

  it('registers the placeholder for a callback payload that refs a hidden schema', () => {
    const { content, storeCtx } = build(
      withCallback({
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Hidden' } } },
      }),
      ['Hidden'],
    );

    const { body, panel } = callbackParts(content);
    const schemaId = panel.mediaTypeSchemas?.['application/json']?.schemaId;
    expect(schemaId).toBe(body.mediaTypeSchemas?.['application/json']?.schemaId);
    expect(storeCtx.schemaStore[schemaId ?? '']?.data).toEqual(placeholder);
  });

  it('gives a callback payload with only an itemSchema a schema id', () => {
    const { content } = build(
      withCallback({
        content: { 'application/x-ndjson': { itemSchema: { type: 'object' } } },
      }),
    );

    expect(
      callbackParts(content).panel.mediaTypeSchemas?.['application/x-ndjson']?.schemaId,
    ).toBeDefined();
  });

  it('lists an externalValue-only callback example in the body node and the panel', () => {
    const { content } = build(
      withCallback({
        content: {
          'application/json': {
            examples: { remote: { externalValue: 'https://example.com/pet.json' } },
          },
        },
      }),
    );

    const { body, panel } = callbackParts(content);
    const panelIds = panel.mediaTypeSchemas?.['application/json']?.exampleIds;
    expect(panelIds).toHaveLength(1);
    expect(panelIds).toEqual(body.mediaTypeSchemas?.['application/json']?.exampleIds);
  });

  it('keeps per-media-type schema and example ids of a response', () => {
    const { content } = build({
      responses: {
        '200': {
          description: 'ok',
          content: {
            'application/json': { schema: { type: 'string' }, example: 'a' },
            'text/plain': { schema: { type: 'integer' } },
          },
        },
      },
    });

    const responses = nodes(content).find(
      (n) => n.nodeType === nodeTypes.ITEM && n.variant === 'responses',
    ) as ItemContentNode;
    const response = responses.responses?.[0];
    expect(response?.mediaTypeContent?.['application/json']?.exampleIds).toEqual([
      'paths/~1pets/post/responses/200/content/application~1json/example',
    ]);
    expect(response?.schemaId).toBe(response?.mediaTypeContent?.['application/json']?.schemaId);
    expect(response?.mediaTypeContent?.['text/plain']?.schemaId).toBeDefined();
  });
});
