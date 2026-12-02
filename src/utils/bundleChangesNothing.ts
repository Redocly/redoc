import {
  getMajorSpecVersion,
  getTypes,
  isMappingRef,
  isRef,
  normalizeTypes,
  parsePointer,
  type NormalizedNodeType,
  type SpecVersion,
} from '@redocly/openapi-core';

import type { Config } from '@redocly/openapi-core';

type PropType = NormalizedNodeType['additionalProperties'];

const SAFE_MAPPING = /^#\/components\/schemas\/([\w.-]+)$/;
const BUNDLED_VERSIONS = new Set(['oas2', 'oas3', 'async2', 'async3']);
const CHANGES = Symbol('changes');

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNamed(type: unknown): type is NormalizedNodeType {
  return typeof (type as { name?: unknown } | null | undefined)?.name === 'string';
}

/** Whether `bundle()` with `config` returns `parsed` unchanged; `false` when in doubt. */
export function bundleChangesNothing(
  parsed: unknown,
  specVersion: SpecVersion,
  config: Config,
): boolean {
  if (!isObject(parsed)) return false;
  const majorVersion = getMajorSpecVersion(specVersion);
  if (!BUNDLED_VERSIONS.has(majorVersion)) return false;
  if (majorVersion !== 'oas2' && !parsed.components) return false;
  if (hasExternalReference(parsed)) return false;

  const types = normalizeTypes(config.extendTypes(getTypes(specVersion), specVersion), config);
  const schemas = isObject(parsed.components) ? parsed.components.schemas : undefined;
  const seen = new Map<string, Set<unknown>>();

  const resolve = (ref: string): unknown => {
    let target: unknown = parsed;
    for (const segment of parsePointer(ref.split('#/')[1] ?? '')) {
      if (isRef(target)) throw CHANGES;
      if (isObject(target) && target[segment] !== undefined) target = target[segment];
      else if (Array.isArray(target) && target[+segment] !== undefined) target = target[+segment];
      else return undefined;
    }
    return target;
  };

  const isSafeMapping = (value: unknown): boolean => {
    if (typeof value !== 'string' || !isMappingRef(value)) return true;
    const name = SAFE_MAPPING.exec(value)?.[1];
    return (
      name !== undefined &&
      isObject(schemas) &&
      Object.hasOwn(schemas, name) &&
      isObject(schemas[name]) &&
      !isRef(schemas[name])
    );
  };

  const walkProp = (type: NormalizedNodeType, propName: string, value: unknown): void => {
    const isExtension =
      type.extensionsPrefix !== undefined && propName.startsWith(type.extensionsPrefix);
    let propType: PropType = Object.hasOwn(type.properties, propName)
      ? type.properties[propName]
      : undefined;
    if (propType === undefined && !isExtension) propType = type.additionalProperties;
    if (typeof propType === 'function') propType = propType(value, propName);
    if (isExtension && !isNamed(propType)) propType = types.SpecExtension;
    if (isNamed(propType)) walk(value, propType);
    else if (propType && propType.resolvable !== false && isRef(value)) throw CHANGES;
  };

  const walk = (node: unknown, type: NormalizedNodeType): void => {
    let resolved = node;
    const hops: object[] = [];
    while (isRef(resolved)) {
      if (hops.includes(resolved)) throw CHANGES;
      hops.push(resolved);
      resolved = resolve(resolved.$ref);
    }
    for (const hop of hops) {
      for (const [key, value] of Object.entries(hop))
        if (key !== '$ref') walkProp(type, key, value);
    }

    if (type.name === 'Discriminator' || type.name === 'DiscriminatorMapping') {
      if (resolved === null) throw CHANGES;
      if (isObject(resolved)) {
        const mappings =
          type.name === 'Discriminator' ? [resolved.defaultMapping] : Object.values(resolved);
        if (!mappings.every(isSafeMapping)) throw CHANGES;
      }
    }

    if (typeof resolved !== 'object' || resolved === null) return;
    let seenOfType = seen.get(type.name);
    if (!seenOfType) seen.set(type.name, (seenOfType = new Set()));
    if (seenOfType.has(resolved)) return;
    seenOfType.add(resolved);

    if (Array.isArray(resolved)) {
      const items = type.items;
      resolved.forEach((item, index) => {
        const itemType = typeof items === 'function' ? items(item, String(index)) : items;
        if (isNamed(itemType)) walk(item, itemType);
      });
      return;
    }
    const prefix = type.extensionsPrefix;
    for (const [key, value] of Object.entries(resolved)) {
      if (
        value !== undefined &&
        (Object.hasOwn(type.properties, key) ||
          type.additionalProperties ||
          (prefix !== undefined && key.startsWith(prefix)))
      ) {
        walkProp(type, key, value);
      }
    }
  };

  try {
    walk(parsed, types.Root);
  } catch (error) {
    if (error === CHANGES || error instanceof RangeError) return false;
    throw error;
  }
  return true;
}

/** Any `$ref` that is not a JSON pointer into the document, or any `externalValue`, anywhere. */
function hasExternalReference(root: unknown): boolean {
  const stack: unknown[] = [root];
  const visited = new Set<object>();
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node !== 'object' || node === null || visited.has(node)) continue;
    visited.add(node);
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }
    const record = node as Record<string, unknown>;
    const ref = record.$ref;
    if (typeof ref === 'string' && ref !== '#' && !ref.startsWith('#/')) return true;
    if (typeof record.externalValue === 'string') return true;
    for (const key in record) stack.push(record[key]);
  }
  return false;
}
