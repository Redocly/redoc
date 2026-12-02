import { buildASTSchema as buildStrictSchema, isTypeDefinitionNode, Kind, visit } from 'graphql';

import type { DefinitionNode, DirectiveNode, DocumentNode, GraphQLSchema } from 'graphql';

import { reportError } from '../../telemetry/reportError.js';

const FEDERATION_DIRECTIVES = new Set([
  'authenticated',
  'composeDirective',
  'context',
  'cost',
  'extends',
  'external',
  'fromContext',
  'inaccessible',
  'interfaceObject',
  'key',
  'link',
  'listSize',
  'override',
  'policy',
  'provides',
  'requires',
  'requiresScopes',
  'shareable',
  'tag',
]);

const federationName = (directive: DirectiveNode) =>
  directive.name.value.replace(/^federation__/, '');

export function buildASTSchema(document: DocumentNode): GraphQLSchema {
  try {
    return buildStrictSchema(document);
  } catch (error) {
    const standalone = withoutFederation(document);
    if (standalone.directives.length === 0) throw error;
    const listed = standalone.directives.map((name) => `@${name}`).join(', ');
    reportError(
      'federationSchema',
      new Error(`Skipped Apollo Federation directives: ${listed}`),
      'Skipped Apollo Federation directives that the GraphQL schema does not declare',
    );
    return buildStrictSchema(standalone.document);
  }
}

function withoutFederation(document: DocumentNode): {
  document: DocumentNode;
  directives: string[];
} {
  const declared = new Set(
    document.definitions.flatMap((node) =>
      node.kind === Kind.DIRECTIVE_DEFINITION ? [node.name.value] : [],
    ),
  );
  const isSkipped = (directive: DirectiveNode) =>
    !declared.has(directive.name.value) && FEDERATION_DIRECTIVES.has(federationName(directive));
  const skipped = new Set<string>();
  const stripped: DocumentNode = visit(document, {
    enter(node) {
      if (node.kind === Kind.DIRECTIVE) {
        if (!isSkipped(node)) return undefined;
        skipped.add(node.name.value);
        return null;
      }
      if (!('directives' in node)) return undefined;
      const inaccessible = node.directives?.find(
        (directive) => isSkipped(directive) && federationName(directive) === 'inaccessible',
      );
      if (!inaccessible) return undefined;
      skipped.add(inaccessible.name.value);
      return null;
    },
  });
  if (skipped.size === 0) return { document, directives: [] };

  const defined = new Set(
    stripped.definitions.flatMap((node) => (isTypeDefinitionNode(node) ? [node.name.value] : [])),
  );
  const definitions = stripped.definitions.map((node): DefinitionNode => {
    if (node.kind !== Kind.OBJECT_TYPE_EXTENSION || defined.has(node.name.value)) return node;
    defined.add(node.name.value);
    return { ...node, kind: Kind.OBJECT_TYPE_DEFINITION };
  });

  return { document: { ...stripped, definitions }, directives: [...skipped].sort() };
}
