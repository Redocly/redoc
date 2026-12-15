import type { MediaTypeContent } from '../../types/content.js';
import type { OpenAPIMediaType, OpenApiStoreContext } from '../../types/openapi.js';

import { schemaKind } from '../../types/common.js';
import { nestedRbacScope, readRbacScope, rbacProp } from '../rbac.js';
import { pickRenderableDescription, registerExample, registerSchema } from '../helpers.js';
import { encodeJsonPointerSegment } from '../../utils/refPointer.js';
import { namedOpenApiExamples } from './named-examples.js';
import { resolveOpenApiExampleValue } from './resolve-openapi-example-value.js';

/**
 * Registers one OpenAPI media-type object's schema (`schema`, else `itemSchema`, under the store
 * context's `ignoreNamedSchemas` policy) and examples in the store. Example ids derive from
 * `mediaPointer` when given, so every caller with the same pointer references the same entries;
 * without it the store assigns them.
 */
export function registerMediaTypeContent(
  storeCtx: OpenApiStoreContext,
  mediaEntry: OpenAPIMediaType,
  mediaPointer: string | undefined,
): MediaTypeContent {
  const schemaSource = mediaEntry.schema ?? mediaEntry.itemSchema;
  const schema = storeCtx.resolver.schema(schemaSource);
  return {
    schemaId: schema
      ? registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
          kind: schemaKind.JSON_SCHEMA,
          data: schema,
        })
      : undefined,
    exampleIds: registerExamples(storeCtx, mediaEntry, mediaPointer?.replace(/^\//, '')),
    ...rbacProp(nestedRbacScope(readRbacScope(mediaEntry), readRbacScope(schemaSource))),
  };
}

function registerExamples(
  storeCtx: OpenApiStoreContext,
  mediaEntry: OpenAPIMediaType,
  idBase: string | undefined,
): string[] | undefined {
  const ids: string[] = [];

  if (mediaEntry.example !== undefined) {
    ids.push(
      registerExample(storeCtx.exampleStore, {
        value: mediaEntry.example,
        ...(idBase && { id: `${idBase}/example` }),
      }),
    );
  }

  for (const { name, example, rbac, componentId } of namedOpenApiExamples(
    mediaEntry.examples,
    storeCtx.document,
  )) {
    const id = registerExample(storeCtx.exampleStore, {
      value: resolveOpenApiExampleValue(example),
      key: name,
      summary: typeof example.summary === 'string' ? example.summary : name,
      description: pickRenderableDescription(example.description),
      externalValue: typeof example.externalValue === 'string' ? example.externalValue : undefined,
      ...rbacProp(rbac),
      ...(idBase && { id: `${idBase}/examples/${encodeJsonPointerSegment(name)}` }),
    });
    ids.push(id);
    if (componentId) storeCtx.componentExampleOf.set(storeCtx.exampleStore[id], componentId);
  }

  return ids.length > 0 ? ids : undefined;
}
