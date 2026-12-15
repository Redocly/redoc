import type { ApiItem, SchemaEntry } from '../types/store.js';
import type { PanelNode } from '../types/content.js';
import type { GrpcSignature } from '../types/proto.js';

import { nodeTypes, panelKind, schemaDialect } from '../types/common.js';
import { buildDeepLinkUrl } from './deep-link.js';
import { toRelativePath } from './url.js';

export const GRPC_SCHEMA_ID_PREFIX = 'components/schemas/';

/**
 * `link` and `fieldLink` are routes, as `ApiItem.routeSlug`. `package` is set only for a field of
 * a message outside the entry file's package, and `name` is then the name without it.
 */
export type GrpcTypeReference = {
  kind: 'method' | 'field';
  name: string;
  package?: string;
  field: string;
  link: string;
  fieldLink: string;
};

type FieldSchema = { $ref?: string; items?: FieldSchema; additionalProperties?: FieldSchema };

export function grpcReferencesPanel(fullName: string): PanelNode {
  return {
    title: 'Referenced in',
    titleTranslationKey: 'referenced',
    children: [{ kind: panelKind.REFERENCES, grpcTypeName: fullName, references: [] }],
  };
}

/** Keyed by the used type's full name: methods in sidebar order, then fields of messages with a page. */
export function buildGrpcReferenceMap(
  schemaStore: Record<string, SchemaEntry>,
  items: ApiItem[],
  pageOf: Record<string, string>,
  basePath: string,
): Record<string, GrpcTypeReference[]> {
  const references: Record<string, GrpcTypeReference[]> = {};
  const add = (
    typeName: string,
    reference: Omit<GrpcTypeReference, 'fieldLink'>,
    suffix: string,
  ) => {
    const fieldLink = buildDeepLinkUrl(basePath, toRelativePath(reference.link, basePath), suffix);
    (references[typeName] ??= []).push({ ...reference, fieldLink });
  };

  for (const service of items) {
    if (!('items' in service) || !Array.isArray(service.items)) continue;
    for (const method of service.items as ApiItem[]) {
      const signature = signatureOf(method);
      if (!signature || !method.routeSlug) continue;
      const name = `${service.label}.${method.label}`;
      const link = method.routeSlug;
      add(signature.request, { kind: 'method', name, field: 'request', link }, 'request');
      add(signature.response, { kind: 'method', name, field: 'response', link }, 'response');
    }
  }

  for (const entry of Object.values(schemaStore)) {
    if (entry.dialect !== schemaDialect.PROTOBUF) continue;
    const fullName = entry.id.slice(GRPC_SCHEMA_ID_PREFIX.length);
    const link = pageOf[fullName];
    if (!link) continue;
    const data = entry.data as { title?: string; properties?: Record<string, FieldSchema> };
    const title = data.title ?? fullName;
    const name = title === fullName ? splitPackage(fullName) : { name: title };
    for (const [field, schema] of Object.entries(data.properties ?? {})) {
      const ref = schema.$ref ?? schema.items?.$ref ?? schema.additionalProperties?.$ref;
      if (!ref) continue;
      add(
        ref.slice(`#/${GRPC_SCHEMA_ID_PREFIX}`.length),
        { kind: 'field', ...name, field, link },
        `path=${field}`,
      );
    }
  }

  return references;
}

function signatureOf(method: ApiItem): GrpcSignature | undefined {
  for (const node of method.content?.children ?? []) {
    if (node.nodeType !== nodeTypes.CONTAINER) continue;
    for (const child of node.children) {
      if (child.nodeType === nodeTypes.HEADER && child.grpcSignature) return child.grpcSignature;
    }
  }
  return undefined;
}

function splitPackage(fullName: string): { name: string; package?: string } {
  const segments = fullName.split('.');
  const typeStart = segments.findIndex((segment) => /^[A-Z]/.test(segment));
  if (typeStart <= 0) return { name: fullName };
  return {
    name: segments.slice(typeStart).join('.'),
    package: segments.slice(0, typeStart).join('.'),
  };
}
