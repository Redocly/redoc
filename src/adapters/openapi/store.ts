import type { ApiStore, SecuritySchemeEntry } from '../../types/store.js';
import type { Referenced } from '../../types/common.js';
import type {
  OpenAPIDefinition,
  OpenAPISchema,
  OpenApiStoreContext,
  SecuritySchemeInput,
} from '../../types/openapi.js';
import type { ApiDocsOptions } from '../../types/options.js';
import type { RbacScope } from '../rbac.js';
import type { ParseMarkdownOptions } from '../utils/parseMarkdown.js';

import { schemaKind } from '../../types/common.js';
import { encodeJsonPointerSegment } from '../../utils/refPointer.js';
import { getImplicitDiscriminatorChildren } from '../../services/schema/dialects/jsonSchema.js';
import {
  registerSchema,
  registerBooleanSchema,
  registerExample,
  pickRenderableDescription,
  registerSecurityScheme,
  resolveRef,
  isRecord,
} from '../helpers.js';
import { readRbacScope, rbacProp, splitRbacSection } from '../rbac.js';
import { parseMarkdown } from '../utils/parseMarkdown.js';
import { resolveOpenApiExampleValue } from './resolve-openapi-example-value.js';
import { namedOpenApiExamples } from './named-examples.js';

function normalizeImplicitDiscriminators(document: OpenAPIDefinition): void {
  const schemas = document.components?.schemas;
  if (!schemas || typeof schemas !== 'object') return;

  const implicitChildren = getImplicitDiscriminatorChildren(document);

  for (const [name, rawSchema] of Object.entries(schemas)) {
    if (!isRecord(rawSchema)) continue;
    const schema: OpenAPISchema = rawSchema;
    const { discriminator } = schema;
    if (
      !discriminator?.propertyName ||
      discriminator.mapping ||
      discriminator['x-explicitMappingOnly'] ||
      Array.isArray(schema.oneOf) ||
      Array.isArray(schema.anyOf)
    ) {
      continue;
    }

    const children = implicitChildren[`#/components/schemas/${encodeJsonPointerSegment(name)}`];
    if (!children?.length) continue;

    const mapping: Record<string, string> = {};
    for (const { ref, value } of children) mapping[value] = ref;
    schemas[name] = { ...schema, discriminator: { ...discriminator, mapping } };
  }
}

export const VALUE_KEYS = new Set([
  'example',
  'examples',
  'x-example',
  'x-examples',
  'default',
  'const',
  'enum',
]);
export const NAME_MAP_KEYS = new Set([
  'properties',
  'patternProperties',
  'dependentSchemas',
  '$defs',
  'definitions',
  'schemas',
  'responses',
  'parameters',
  'headers',
  'requestBodies',
  'pathItems',
  'callbacks',
  'webhooks',
]);

function qualifyBareMappingNames(document: OpenAPIDefinition): void {
  const schemas = document.components?.schemas;
  if (!isRecord(schemas)) return;
  const qualify = (target: unknown) =>
    typeof target === 'string' && !/[#/]/.test(target) && Object.hasOwn(schemas, target)
      ? `#/components/schemas/${encodeJsonPointerSegment(target)}`
      : target;

  const seen = new WeakSet<object>();
  const visit = (node: unknown, keysAreNames = false): void => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    const discriminator = !keysAreNames && isRecord(node) ? node.discriminator : undefined;
    if (isRecord(discriminator) && typeof discriminator.propertyName === 'string') {
      if (isRecord(discriminator.mapping)) {
        for (const key of Object.keys(discriminator.mapping)) {
          discriminator.mapping[key] = qualify(discriminator.mapping[key]);
        }
      }
      if (discriminator.defaultMapping) {
        discriminator.defaultMapping = qualify(discriminator.defaultMapping);
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (keysAreNames || !VALUE_KEYS.has(key))
        visit(value, !keysAreNames && NAME_MAP_KEYS.has(key));
    }
  };
  visit(document);
}

/** Changes `document`: the `mapping` of a discriminator has references, also to the schemas that extend its schema. */
export function normalizeDiscriminators(document: OpenAPIDefinition): void {
  qualifyBareMappingNames(document);
  normalizeImplicitDiscriminators(document);
}

/** The store entry of the security scheme `name`; `doc` holds the target of its `$ref`. */
export function securitySchemeEntry(
  name: string,
  rawScheme: Referenced<SecuritySchemeInput>,
  doc: Record<string, unknown>,
  options: ParseMarkdownOptions,
  sectionRbac?: RbacScope,
): SecuritySchemeEntry {
  const scheme =
    resolveRef<SecuritySchemeInput>(doc, rawScheme) ?? (rawScheme as SecuritySchemeInput);
  return {
    id: name,
    type: scheme.type,
    scheme: scheme.scheme,
    bearerFormat: scheme.bearerFormat,
    description: scheme.description ? parseMarkdown(scheme.description, options) : undefined,
    in: scheme.in,
    paramName: scheme.name,
    openIdConnectUrl: scheme.openIdConnectUrl,
    oauth2MetadataUrl: scheme.oauth2MetadataUrl,
    deprecated: scheme.deprecated,
    flows: scheme.flows,
    ...rbacProp(readRbacScope(rawScheme) ?? readRbacScope(scheme) ?? sectionRbac),
  };
}

export function populateOpenApiStore(
  document: OpenAPIDefinition,
  storeCtx: OpenApiStoreContext,
  options: ApiDocsOptions,
): ApiStore {
  const { schemaStore, exampleStore, securitySchemeStore, hashIndex } = storeCtx;
  const { resolver } = storeCtx;
  const doc = storeCtx.document;

  normalizeDiscriminators(document);

  const components = document.components;

  if (!components) {
    return { schemaStore, exampleStore, securitySchemeStore };
  }

  if (components.schemas) {
    const { sectionRbac, entries } = splitRbacSection(components.schemas);
    for (const [name, rawSchema] of entries) {
      if (typeof rawSchema === 'boolean') {
        registerBooleanSchema(schemaStore, {
          id: `components/schemas/${name}`,
          kind: schemaKind.JSON_SCHEMA,
          title: name,
          booleanSchema: rawSchema,
          ...rbacProp(sectionRbac),
        });
        continue;
      }
      const schema = resolver.schema(rawSchema);
      if (!schema) continue;
      registerSchema(schemaStore, hashIndex, {
        id: `components/schemas/${name}`,
        kind: schemaKind.JSON_SCHEMA,
        title: typeof schema.title === 'string' ? schema.title : name,
        data: schema,
        ...rbacProp(sectionRbac),
      });
    }
  }

  for (const { name, example, rbac } of namedOpenApiExamples(components.examples, doc)) {
    registerExample(exampleStore, {
      id: `components/examples/${name}`,
      value: resolveOpenApiExampleValue(example),
      summary: typeof example.summary === 'string' ? example.summary : undefined,
      description: pickRenderableDescription(example.description),
      externalValue: example.externalValue,
      ...rbacProp(rbac),
    });
  }

  if (components.securitySchemes) {
    const { sectionRbac, entries } = splitRbacSection(components.securitySchemes);
    for (const [name, rawSchema] of entries) {
      if (!rawSchema || typeof rawSchema !== 'object') continue;
      registerSecurityScheme(
        securitySchemeStore,
        securitySchemeEntry(name, rawSchema, doc, options, sectionRbac),
      );
    }
  }

  return { schemaStore, exampleStore, securitySchemeStore };
}
