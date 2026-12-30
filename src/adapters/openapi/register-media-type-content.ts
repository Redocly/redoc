import type { MediaTypeContent } from '../../types/content.js';
import type { OpenAPIMediaType, OpenApiStoreContext } from '../../types/openapi.js';

import { schemaKind } from '../../types/common.js';
import { nestedRbacScope, readRbacScope, refPathRbacScope, rbacProp } from '../rbac.js';
import {
  isRecord,
  pickRenderableDescription,
  registerExample,
  registerSchema,
  schemaExampleValues,
} from '../helpers.js';
import { encodeJsonPointerSegment, refPointerToStoreId } from '../../utils/refPointer.js';
import { usesItemSchema } from '../../utils/media-type.js';
import { namedOpenApiExamples } from './named-examples.js';
import { resolveOpenApiExampleValue } from './resolve-openapi-example-value.js';

/**
 * Registers one OpenAPI media-type object's schema (`schema`, else `itemSchema`, under the store
 * context's `ignoreNamedSchemas` policy) and examples in the store. A media type without examples
 * of its own takes the `examples` list of its schema, each value as a stream of one item when the
 * schema is `itemSchema`. Example ids derive from `mediaPointer` when given, so every caller with
 * the same pointer references the same entries; without it the store assigns them. The examples of
 * a `$ref` schema derive their ids from the `$ref`. Each carries the scope of the schema's store
 * entry and of every record on the `$ref` path.
 */
export function registerMediaTypeContent(
  storeCtx: OpenApiStoreContext,
  mediaEntry: OpenAPIMediaType,
  mediaPointer: string | undefined,
): MediaTypeContent {
  const schemaSource = mediaEntry.schema ?? mediaEntry.itemSchema;
  const schema = storeCtx.resolver.schema(schemaSource);
  const schemaId = schema
    ? registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
        kind: schemaKind.JSON_SCHEMA,
        data: schema,
      })
    : undefined;
  return {
    schemaId,
    exampleIds: registerExamples(
      storeCtx,
      mediaEntry,
      mediaPointer?.replace(/^\//, ''),
      schema,
      schemaId,
    ),
    ...rbacProp(nestedRbacScope(readRbacScope(mediaEntry), readRbacScope(schemaSource))),
  };
}

function registerExamples(
  storeCtx: OpenApiStoreContext,
  mediaEntry: OpenAPIMediaType,
  idBase: string | undefined,
  schema: Record<string, unknown> | undefined,
  schemaId: string | undefined,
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

  if (ids.length === 0) {
    const isItem = usesItemSchema(mediaEntry);
    const schemaSource = mediaEntry.schema ?? mediaEntry.itemSchema;
    const ref = isRecord(schemaSource) ? schemaSource.$ref : undefined;
    const listBase =
      typeof ref === 'string' ? refPointerToStoreId(ref) : idBase && `${idBase}/schema`;
    const listId = listBase && `${listBase}/${isItem ? 'itemExamples' : 'examples'}`;
    const scope = nestedRbacScope(
      readRbacScope(schemaId === undefined ? undefined : storeCtx.schemaStore[schemaId]),
      nestedRbacScope(refPathRbacScope(storeCtx.document, schemaSource), readRbacScope(schema)),
    );
    schemaExampleValues(schema).forEach((value, index) => {
      ids.push(
        registerExample(storeCtx.exampleStore, {
          value: isItem ? [value] : value,
          ...(listId && { id: `${listId}/${index}` }),
          ...rbacProp(scope),
        }),
      );
    });
  }

  return ids.length > 0 ? ids : undefined;
}
