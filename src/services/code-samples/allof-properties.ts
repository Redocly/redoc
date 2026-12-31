import type { SchemaEntry } from '../../types/store.js';

import { isRecord } from '../../utils/is-record.js';
import { refPointerToStoreId, resolveStorePointer } from '../../utils/refPointer.js';

/** Keywords that cause `openapi-sampler` to infer a type, value, or composition for a schema. */
const SAMPLE_SCHEMA_KEYWORDS = new Set([
  '$ref',
  'type',
  'example',
  'default',
  'const',
  'allOf',
  'oneOf',
  'anyOf',
  // `openapi-sampler` infer.js schemaKeywordTypes
  'multipleOf',
  'maximum',
  'exclusiveMaximum',
  'minimum',
  'exclusiveMinimum',
  'maxLength',
  'minLength',
  'pattern',
  'items',
  'maxItems',
  'minItems',
  'uniqueItems',
  'additionalItems',
  'prefixItems',
  'maxProperties',
  'minProperties',
  'required',
  'additionalProperties',
  'properties',
  'patternProperties',
  'dependencies',
]);

/** True when a schema defines a type, value, `$ref`, or composition rather than only annotations. */
function hasSampleableSchema(schema: Record<string, unknown>): boolean {
  for (const [key, value] of Object.entries(schema)) {
    if (value !== undefined && SAMPLE_SCHEMA_KEYWORDS.has(key)) return true;
  }
  if (Array.isArray(schema.examples) && schema.examples.length > 0) return true;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return true;
  if (schema.if !== undefined && schema.then !== undefined) return true;
  return false;
}

function hasExplicitValue(schema: Record<string, unknown>): boolean {
  return (
    schema.example !== undefined ||
    schema.default !== undefined ||
    schema.const !== undefined ||
    (Array.isArray(schema.examples) && schema.examples.length > 0) ||
    (Array.isArray(schema.enum) && schema.enum.length > 0)
  );
}

function resolveRefTarget(
  node: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
  visitedRefs: Set<string>,
): { target: Record<string, unknown>; refId: string } | undefined {
  if (typeof node.$ref !== 'string') return undefined;
  const refId = refPointerToStoreId(node.$ref);
  if (visitedRefs.has(refId)) return undefined;
  const direct = schemaStore[refId]?.data;
  if (direct) return { target: direct, refId };
  const resolved = resolveStorePointer(node.$ref, (id) => schemaStore[id]?.data);
  return isRecord(resolved) ? { target: resolved, refId } : undefined;
}

function mergeAnnotationIntoProperty(
  previous: Record<string, unknown>,
  annotation: Record<string, unknown>,
): Record<string, unknown> {
  const definedAnnotations = Object.fromEntries(
    Object.entries(annotation).filter(([, value]) => value !== undefined),
  );
  if (typeof previous.$ref === 'string') {
    if (
      definedAnnotations.readOnly !== undefined ||
      definedAnnotations.writeOnly !== undefined
    ) {
      return { ...definedAnnotations, allOf: [previous] };
    }
    return previous;
  }
  return { ...previous, ...definedAnnotations };
}

function mergeTrackedProperty(
  previous: Record<string, unknown> | undefined,
  current: Record<string, unknown>,
): Record<string, unknown> {
  if (
    previous &&
    isRecord(previous.properties) &&
    isRecord(current.properties) &&
    !hasExplicitValue(previous) &&
    !hasExplicitValue(current)
  ) {
    const mergedProps: Record<string, unknown> = { ...previous.properties };
    for (const [key, value] of Object.entries(current.properties)) {
      if (!isRecord(value)) continue;
      if (hasSampleableSchema(value)) {
        const prevChild = isRecord(mergedProps[key]) ? mergedProps[key] : undefined;
        mergedProps[key] = mergeTrackedProperty(prevChild, value);
      }
    }
    return { ...previous, ...current, properties: mergedProps };
  }
  return current;
}

function collectDefinedProperties(
  node: unknown,
  definedProps: Map<string, Record<string, unknown>>,
  schemaStore: Record<string, SchemaEntry>,
  visitedRefs: Set<string>,
): void {
  if (!isRecord(node)) return;
  if (typeof node.$ref === 'string') {
    const resolved = resolveRefTarget(node, schemaStore, visitedRefs);
    if (!resolved) return;
    const nextVisited = new Set(visitedRefs);
    nextVisited.add(resolved.refId);
    collectDefinedProperties(resolved.target, definedProps, schemaStore, nextVisited);
    return;
  }
  if (isRecord(node.properties)) {
    for (const [propName, propSchema] of Object.entries(node.properties)) {
      if (isRecord(propSchema) && hasSampleableSchema(propSchema)) {
        definedProps.set(propName, mergeTrackedProperty(definedProps.get(propName), propSchema));
      }
    }
  }
  if (Array.isArray(node.allOf)) {
    for (const member of node.allOf) {
      collectDefinedProperties(member, definedProps, schemaStore, visitedRefs);
    }
  }
}

function patchObjectProperties(
  properties: Record<string, unknown>,
  definedProps: Map<string, Record<string, unknown>>,
): Record<string, unknown> | undefined {
  let patched: Record<string, unknown> | undefined;
  for (const [propName, propSchema] of Object.entries(properties)) {
    if (!isRecord(propSchema)) continue;
    const previous = definedProps.get(propName);
    if (!previous) continue;

    if (!hasSampleableSchema(propSchema)) {
      patched ??= { ...properties };
      patched[propName] = mergeAnnotationIntoProperty(previous, propSchema);
      continue;
    }

    if (
      isRecord(previous.properties) &&
      isRecord(propSchema.properties) &&
      !hasExplicitValue(previous) &&
      !hasExplicitValue(propSchema)
    ) {
      const nestedDefined = new Map<string, Record<string, unknown>>();
      for (const [nestedName, nestedSchema] of Object.entries(previous.properties)) {
        if (isRecord(nestedSchema) && hasSampleableSchema(nestedSchema)) {
          nestedDefined.set(nestedName, nestedSchema);
        }
      }
      if (nestedDefined.size > 0) {
        const patchedNested = patchObjectProperties(propSchema.properties, nestedDefined);
        if (patchedNested) {
          patched ??= { ...properties };
          patched[propName] = { ...propSchema, properties: patchedNested };
        }
      }
    }
  }
  return patched;
}

function patchAllOfBranch(
  branch: unknown,
  definedProps: Map<string, Record<string, unknown>>,
  schemaStore: Record<string, SchemaEntry>,
  refSiblingsApply: boolean,
  visitedRefs: Set<string>,
  collapseInlined: (schema: Record<string, unknown>) => Record<string, unknown>,
): unknown {
  if (!isRecord(branch) || definedProps.size === 0) return branch;

  if (typeof branch.$ref === 'string') {
    const resolved = resolveRefTarget(branch, schemaStore, visitedRefs);
    if (!resolved) return branch;
    const nextVisited = new Set(visitedRefs);
    nextVisited.add(resolved.refId);
    const patchedTarget = patchAllOfBranch(
      resolved.target,
      definedProps,
      schemaStore,
      refSiblingsApply,
      nextVisited,
      collapseInlined,
    );
    if (patchedTarget === resolved.target || !isRecord(patchedTarget)) return branch;
    const { $ref: _ref, ...siblings } = branch;
    const inlined =
      refSiblingsApply && Object.keys(siblings).length > 0
        ? { ...patchedTarget, ...siblings }
        : patchedTarget;
    return collapseInlined(inlined);
  }

  const patchedProps = isRecord(branch.properties)
    ? patchObjectProperties(branch.properties, definedProps)
    : undefined;

  let patchedAllOf: unknown[] | undefined;
  if (Array.isArray(branch.allOf)) {
    const localDefined = new Map(definedProps);
    if (isRecord(branch.properties)) {
      collectDefinedProperties({ properties: branch.properties }, localDefined, schemaStore, visitedRefs);
    }
    for (let i = 0; i < branch.allOf.length; i++) {
      const member = branch.allOf[i];
      const patchedMember = patchAllOfBranch(
        member,
        localDefined,
        schemaStore,
        refSiblingsApply,
        visitedRefs,
        collapseInlined,
      );
      if (patchedMember !== member) {
        patchedAllOf ??= branch.allOf.slice();
        patchedAllOf[i] = patchedMember;
      }
      collectDefinedProperties(patchedMember, localDefined, schemaStore, visitedRefs);
    }
  }

  if (!patchedProps && !patchedAllOf) return branch;
  return {
    ...branch,
    ...(patchedProps && { properties: patchedProps }),
    ...(patchedAllOf && { allOf: patchedAllOf }),
  };
}

/**
 * Prevent annotation-only property entries in later `allOf` members from overriding earlier
 * defined property schemas with `null` in `openapi-sampler`.
 */
export function preserveAllOfPropertySchemas(
  node: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
  refSiblingsApply: boolean,
  collapseInlined: (schema: Record<string, unknown>) => Record<string, unknown>,
): Record<string, unknown> {
  if (!Array.isArray(node.allOf) || node.allOf.length === 0) return node;

  const definedProps = new Map<string, Record<string, unknown>>();
  if (isRecord(node.properties)) {
    collectDefinedProperties({ properties: node.properties }, definedProps, schemaStore, new Set());
  }

  let patchedAllOf: unknown[] | undefined;
  for (let i = 0; i < node.allOf.length; i++) {
    const member = node.allOf[i];
    const patchedMember = patchAllOfBranch(
      member,
      definedProps,
      schemaStore,
      refSiblingsApply,
      new Set(),
      collapseInlined,
    );
    if (patchedMember !== member) {
      patchedAllOf ??= node.allOf.slice();
      patchedAllOf[i] = patchedMember;
    }
    collectDefinedProperties(patchedMember, definedProps, schemaStore, new Set());
  }

  return patchedAllOf ? { ...node, allOf: patchedAllOf } : node;
}
