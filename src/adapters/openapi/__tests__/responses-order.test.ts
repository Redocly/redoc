import { describe, it, expect } from 'vitest';

import type { ContentNode, ItemContentNode } from '../../../types/content.js';
import type { OpenAPIDefinition } from '../../../types/openapi.js';

import { processOpenApiDocument } from '../index.js';
import { collectAllItems } from '../../__tests__/utils.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { nodeTypes } from '../../../types/common.js';

const options = {
  ...normalizeOptions({ specType: 'openapi', downloadUrls: [], metadata: {} }),
  markdownParser: markdocParser,
};

const responses = {
  '4XX': { description: 'client error' },
  '2XX': { description: 'success' },
  default: { description: 'other' },
  '403': { description: 'forbidden' },
  '201': { description: 'created' },
  '200': { description: 'ok' },
};

function collectContentNodes(nodes: ContentNode[] = []): ContentNode[] {
  return nodes.flatMap((node) => [
    node,
    ...collectContentNodes((node as { children?: ContentNode[] }).children),
  ]);
}

function isResponses(node: ContentNode): node is ItemContentNode {
  return node.nodeType === nodeTypes.ITEM && node.variant === 'responses';
}

describe('openapi adapter response order', () => {
  it('lists each range after the specific codes of its class and default last', async () => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'T', version: '1' },
      paths: {
        '/orders': {
          post: {
            operationId: 'createOrder',
            responses,
            callbacks: {
              onOrderStatus: {
                '{$request.body#/callbackUrl}': { post: { summary: 'Order status', responses } },
              },
            },
          },
        },
      },
    } as unknown as OpenAPIDefinition;

    const { items } = await processOpenApiDocument({
      type: 'openapi',
      document,
      basePath: '/api',
      options,
    });

    const operation = collectAllItems(items).find((item) => item.label === 'createOrder');
    const nodes = collectContentNodes(operation?.content?.children);
    const callback = nodes.find(
      (node): node is ItemContentNode =>
        node.nodeType === nodeTypes.ITEM && node.variant === 'callback',
    );
    const expected = ['200', '201', '2XX', '403', '4XX', 'default'];

    expect(nodes.find(isResponses)?.responses?.map(({ code }) => code)).toEqual(expected);
    expect(
      callback?.callback?.contentChildren?.find(isResponses)?.responses?.map(({ code }) => code),
    ).toEqual(expected);
  });
});
