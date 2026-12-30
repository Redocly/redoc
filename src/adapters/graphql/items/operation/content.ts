import { getNamedType } from 'graphql';

import type { GraphQLField } from 'graphql';
import type { ApiItemContent, ContentNode, PanelNode } from '../../../../types/content.js';
import type { ItemVariant } from '../../../../types/common.js';
import type { ParseMarkdownOptions } from '../../../utils/parseMarkdown.js';

import { contentType, nodeTypes, panelKind } from '../../../../types/common.js';
import { parseMarkdown } from '../../../utils/parseMarkdown.js';
import { serializeAppliedDirectives } from '../../serializeType.js';

type OperationType = 'query' | 'mutation' | 'subscription';

export function buildOperationContent(
  operation: GraphQLField<unknown, unknown>,
  rootTypeName: string,
  operationType: OperationType,
  variant: ItemVariant,
  markdownOptions: ParseMarkdownOptions,
): ApiItemContent {
  const returnType = getNamedType(operation.type);
  const returnSchemaId = `types/${returnType.name}`;

  const children: ContentNode[] = [
    {
      nodeType: nodeTypes.HEADER,
      level: 3,
      label: operation.name,
      showPageActions: true,
      graphqlReturnType: operation.type.toString(),
      graphqlArgs: operation.args?.map((a) => ({ name: a.name })),
      graphqlDeprecated: !!operation.deprecationReason,
      graphqlOperationType: operationType,
    },
  ];

  if (operation.deprecationReason) {
    children.push({
      nodeType: nodeTypes.ADMONITION,
      admonitionType: 'warning',
      name: 'Deprecation reason',
      nameTranslationKey: 'deprecationReason',
      content: parseMarkdown(operation.deprecationReason, markdownOptions),
    });
  }

  const descriptionContent = parseMarkdown(operation.description, markdownOptions);
  if (descriptionContent) {
    children.push({ nodeType: nodeTypes.MARKDOC, content: descriptionContent });
  }

  children.push({
    nodeType: nodeTypes.ITEM,
    variant: 'requires-scopes',
    graphqlTypeName: rootTypeName,
    graphqlFieldName: operation.name,
    graphqlOperationType: operationType,
  });

  if (serializeAppliedDirectives(operation)) {
    children.push({
      nodeType: nodeTypes.ITEM,
      variant: 'applied-directives',
      label: 'Directives',
      labelTranslationKey: 'directives',
      graphqlTypeName: rootTypeName,
      graphqlFieldName: operation.name,
      graphqlOperationType: operationType,
    });
  }

  if (operation.args && operation.args.length > 0) {
    children.push({
      nodeType: nodeTypes.ITEM,
      variant: 'graphql-args',
      label: 'Arguments',
      labelTranslationKey: 'arguments.label',
      graphqlTypeName: rootTypeName,
      graphqlFieldName: operation.name,
      graphqlOperationType: operationType,
    });
  }

  children.push({
    nodeType: nodeTypes.ITEM,
    variant: 'return-type',
    label: 'Return type',
    labelTranslationKey: 'returnTypes.label',
    schemaId: returnSchemaId,
    graphqlTypeName: returnType.name,
    graphqlOperationType: operationType,
    graphqlFieldName: operation.name,
  });

  const panels: PanelNode[] = [
    {
      children: [
        {
          kind: panelKind.GRAPHQL_QUERY,
          graphqlOperationData: {
            operationType,
            operationName: operation.name,
            typeName: returnType.name,
          },
          schemaId: returnSchemaId,
          examples: [],
        },
      ],
    },
    {
      children: [
        {
          kind: panelKind.GRAPHQL_RESPONSE,
          graphqlOperationData: {
            operationType,
            operationName: operation.name,
            typeName: returnType.name,
          },
          schemaId: returnSchemaId,
          examples: [],
        },
      ],
    },
  ];

  return {
    contentType: contentType.ITEM,
    itemVariant: variant,
    meta: {
      name: rootTypeName,
      returnType: operation.type.toString(),
      deprecated: !!operation.deprecationReason,
    },
    children: [{ nodeType: nodeTypes.CONTAINER, children, panels }],
  };
}
