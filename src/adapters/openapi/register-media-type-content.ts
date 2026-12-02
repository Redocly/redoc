import type { MediaTypeContent } from '../../types/content.js';
import type { OpenAPIExample, OpenAPIMediaType, OpenApiStoreContext } from '../../types/openapi.js';

import { schemaKind } from '../../types/common.js';
import { isRbacKey, readRbacScope, rbacProp } from '../rbac.js';
import {
  pickRenderableDescription,
  registerExample,
  registerSchema,
  resolveRef,
} from '../helpers.js';
import { encodeJsonPointerSegment } from '../../utils/refPointer.js';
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
    ...rbacProp(readRbacScope(schemaSource)),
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

  if (mediaEntry.examples && typeof mediaEntry.examples === 'object') {
    const sectionRbac = readRbacScope(mediaEntry.examples);
    for (const [name, rawExample] of Object.entries(mediaEntry.examples)) {
      if (isRbacKey(name)) continue;
      if (!rawExample || typeof rawExample !== 'object') continue;
      const example = (resolveRef(storeCtx.document, rawExample) ?? rawExample) as OpenAPIExample;
      const exampleRbac = readRbacScope(rawExample) ?? readRbacScope(example) ?? sectionRbac;
      ids.push(
        registerExample(storeCtx.exampleStore, {
          value: resolveOpenApiExampleValue(example),
          key: name,
          summary: typeof example.summary === 'string' ? example.summary : name,
          description: pickRenderableDescription(example.description),
          externalValue:
            typeof example.externalValue === 'string' ? example.externalValue : undefined,
          ...rbacProp(exampleRbac),
          ...(idBase && { id: `${idBase}/examples/${encodeJsonPointerSegment(name)}` }),
        }),
      );
    }
  }

  return ids.length > 0 ? ids : undefined;
}
