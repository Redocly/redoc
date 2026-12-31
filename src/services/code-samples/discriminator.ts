import type { OpenAPIDiscriminator } from '../../types/openapi.js';
import type { SchemaEntry } from '../../types/store.js';
import type { SchemaNode } from '../../types/schema.js';

import { schemaDialect } from '../../types/common.js';
import { buildVariantStateKey } from '../../utils/variant-state-key.js';
import {
  afterVariantPick,
  MAX_EXPANDED_VARIANT_OPTIONS,
  nextVariantGroupKind,
} from '../../utils/variant-groups.js';
import { appendVariantSuffix } from '../../utils/deep-link.js';
import { deriveVariantLabel } from '../schema/variant-label.js';
import { refPointerToStoreId, resolveStorePointer } from '../../utils/refPointer.js';
import { containsItself } from '../../utils/contains-itself.js';
import { openapiAppliesRefSiblings } from '../../utils/openapi-version.js';
import { preserveAllOfPropertySchemas } from './allof-properties.js';

function getDiscriminator(data: Record<string, unknown>): OpenAPIDiscriminator | undefined {
  return data.discriminator as OpenAPIDiscriminator | undefined;
}

type EffectiveDiscriminator = {
  propertyName: string;
  mapping: Record<string, string>;
  defaultMapping?: string;
  variantsNode?: Record<string, unknown>;
};

export function findEffectiveDiscriminator(
  schemaData: Record<string, unknown> | undefined,
  schemaStore: Record<string, SchemaEntry>,
  visited: Set<string> = new Set(),
): EffectiveDiscriminator | undefined {
  if (!schemaData) return undefined;

  const direct = getDiscriminator(schemaData);
  if (direct?.propertyName && (direct.mapping || schemaData.oneOf || schemaData.anyOf)) {
    return {
      propertyName: direct.propertyName,
      mapping: direct.mapping ?? {},
      ...(direct.defaultMapping && { defaultMapping: direct.defaultMapping }),
      ...((Array.isArray(schemaData.oneOf) || Array.isArray(schemaData.anyOf)) && {
        variantsNode: schemaData,
      }),
    };
  }

  const allOf = schemaData.allOf;
  if (!Array.isArray(allOf)) return undefined;

  for (const branch of allOf) {
    if (!branch || typeof branch !== 'object') continue;
    const record = branch as Record<string, unknown>;

    if (typeof record.$ref === 'string') {
      const refId = refPointerToStoreId(record.$ref);
      if (visited.has(refId)) continue;
      visited.add(refId);
      const entry = schemaStore[refId];
      if (entry) {
        const found = findEffectiveDiscriminator(entry.data, schemaStore, visited);
        if (found) return found;
      }
      continue;
    }

    const found = findEffectiveDiscriminator(record, schemaStore, visited);
    if (found) return found;
  }

  return undefined;
}

function isNonEmptyObject(value: unknown): value is Record<string, unknown> {
  return (
    !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0
  );
}

function derefSchemaFromStore(
  value: unknown,
  schemaStore: Record<string, SchemaEntry>,
): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.$ref !== 'string') return record;
  const id = refPointerToStoreId(record.$ref);
  return schemaStore[id]?.data;
}

/** `derefSchemaFromStore`, plus a ref into part of a stored schema and the bare refs behind it. */
function derefPointerFromStore(
  value: unknown,
  schemaStore: Record<string, SchemaEntry>,
  seen = new Set<object>(),
): Record<string, unknown> | undefined {
  const data = derefSchemaFromStore(value, schemaStore);
  if (data || !value || typeof value !== 'object') return data;
  const record = value as Record<string, unknown>;
  if (seen.has(record)) return undefined;
  seen.add(record);
  const target = resolveStorePointer(record.$ref as string, (key) => schemaStore[key]?.data);
  // Only an alias is followed further; keywords next to a target's `$ref` make it a schema itself.
  return target && isBareRef(target) ? derefPointerFromStore(target, schemaStore, seen) : target;
}

function isBareRef(node: Record<string, unknown>): boolean {
  return Object.keys(node).every((key) => key === '$ref' || ANNOTATION_ONLY_HOST_KEYS.has(key));
}

function resolveStoreIdFromRef(
  value: unknown,
  schemaStore: Record<string, SchemaEntry>,
): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.$ref !== 'string') return undefined;
  const id = refPointerToStoreId(record.$ref);
  return schemaStore[id] ? id : undefined;
}

type SchemaVariantOption = {
  label: string;
  schemaId: string;
  mappingKey?: string;
  isDefaultMapping?: boolean;
  isDeprecated?: boolean;
};

export type SchemaVariantAxis = {
  kind: 'discriminator' | 'oneOf' | 'anyOf';
  stateKey: string;
  options: SchemaVariantOption[];
  localPart: string;
  parentPath: string[];
};

const ONE_OF_LOCAL_PART = 'One of:';
const ANY_OF_LOCAL_PART = 'Any of:';
const ONE_OF_SCOPE_MARKER = /&oneof=(\d+)/g;
const DEFAULT_MAPPING_LABEL = 'Default mapping';
const DISCRIMINATOR_SCOPE_MARKER = /&d=(\d+)/g;

/** The picks of `activeOneOf` without those made in a discriminator option that is not selected. */
function picksOfSelectedOptions(
  activeOneOf: Record<string, number> | undefined,
  activeDiscriminator: Record<string, number> | undefined,
): Record<string, number> | undefined {
  if (!activeOneOf) return activeOneOf;
  // A nested discriminator on the same property implies its option and stores no key for it.
  const selectedAt = (parent: string): number | undefined => {
    const prefix = parent && `${parent}/`;
    return Object.entries(activeDiscriminator ?? {}).find(
      ([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes('/'),
    )?.[1];
  };
  return Object.fromEntries(
    Object.entries(activeOneOf).filter(([key]) =>
      [...key.matchAll(DISCRIMINATOR_SCOPE_MARKER)].every((marker) => {
        const selected = selectedAt(key.slice(0, marker.index));
        return selected === undefined || selected === Number(marker[1]);
      }),
    ),
  );
}

function isDeprecated(node: Record<string, unknown> | undefined): boolean {
  return !!node?.deprecated;
}

function variantSchemaForLabelDerivation(
  variantRef: unknown,
  schemaStore: Record<string, SchemaEntry>,
): SchemaNode {
  if (!variantRef || typeof variantRef !== 'object') return {};
  const record = variantRef as Record<string, unknown>;
  if (typeof record.$ref === 'string') {
    const entry = schemaStore[refPointerToStoreId(record.$ref)];
    // A ref the store cannot resolve — a missing schema, or one hidden from this
    // viewer — must not lend its name to the label.
    if (!entry) return {};
    const merged = { ...entry.data, ...record } as SchemaNode;
    merged['x-original-ref'] = record.$ref;
    return merged;
  }
  if (!Array.isArray(record.allOf) || containsItself(record)) return record;
  const { allOf, ...own } = record;
  return Object.assign(
    {},
    ...allOf.map((part) => variantSchemaForLabelDerivation(part, schemaStore)),
    own,
  );
}

/**
 * Mirrors the schema panel: a mapping target that is not in the store — a missing schema,
 * or one hidden from this viewer — must not become an option.
 */
function storedTarget(
  ref: string,
  schemaStore: Record<string, SchemaEntry>,
): { schemaId: string; entry: SchemaEntry } | undefined {
  const schemaId = refPointerToStoreId(ref);
  const entry = schemaStore[schemaId];
  return entry ? { schemaId, entry } : undefined;
}

function buildDiscriminatorAxis(
  discriminator: EffectiveDiscriminator,
  schemaStore: Record<string, SchemaEntry>,
  parentPath: string[],
): SchemaVariantAxis | undefined {
  const mappingEntries = Object.entries(discriminator.mapping);
  if (mappingEntries.length === 0) return undefined;

  const defaultRef = discriminator.defaultMapping;
  const options: SchemaVariantOption[] = [];

  for (const [mappingKey, ref] of mappingEntries) {
    const target = storedTarget(ref, schemaStore);
    if (!target) continue;
    options.push({
      label: mappingKey,
      schemaId: target.schemaId,
      mappingKey,
      isDeprecated: isDeprecated(target.entry.data),
    });
  }

  const defaultTarget = defaultRef ? storedTarget(defaultRef, schemaStore) : undefined;
  if (defaultRef && defaultTarget) {
    // Fold by name, mirroring the schema panel: only the entry named like the
    // schema collapses into 'Default mapping'; explicit names stay listed.
    const implicitName = defaultRef.split('/').pop();
    const foldIdx = options.findIndex((option) => option.label === implicitName);
    if (foldIdx !== -1) options.splice(foldIdx, 1);
    options.push({
      label: DEFAULT_MAPPING_LABEL,
      schemaId: defaultTarget.schemaId,
      isDefaultMapping: true,
      isDeprecated: isDeprecated(defaultTarget.entry.data),
    });
  }

  return {
    kind: 'discriminator',
    stateKey: buildVariantStateKey(parentPath, discriminator.propertyName),
    options,
    localPart: discriminator.propertyName,
    parentPath,
  };
}

function buildOneOfAxis(
  variants: unknown[],
  parentSchema: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
  parentPath: string[],
  kind: 'oneOf' | 'anyOf',
): SchemaVariantAxis | undefined {
  if (!variants.length) return undefined;

  const localPart = kind === 'anyOf' ? ANY_OF_LOCAL_PART : ONE_OF_LOCAL_PART;
  const options: SchemaVariantOption[] = [];
  const seen = new Map<string, number>();

  for (let i = 0; i < variants.length; i++) {
    const raw = variants[i];
    const variantNode = variantSchemaForLabelDerivation(raw, schemaStore);
    const { label: baseLabel } = deriveVariantLabel(variantNode, parentSchema);
    const dedupCount = (seen.get(baseLabel) ?? 0) + 1;
    seen.set(baseLabel, dedupCount);
    const label = dedupCount === 1 ? baseLabel : `${baseLabel} (${dedupCount})`;

    const schemaId = resolveStoreIdFromRef(raw, schemaStore) ?? '';
    options.push({
      label,
      schemaId,
      isDeprecated: isDeprecated(schemaStore[schemaId]?.data ?? (raw as Record<string, unknown>)),
    });
  }

  return {
    kind,
    stateKey: buildVariantStateKey(parentPath, localPart),
    options,
    localPart,
    parentPath,
  };
}

type VariantGroup = { list: unknown[]; openRefs: ReadonlySet<string> };

/** `parts` has the schema node or `$ref` that each part comes from as its key, so it merges once. */
type VariantGroups = {
  parts: Map<unknown, unknown>;
  oneOf: VariantGroup[];
  anyOf: VariantGroup[];
};

function opaquePart(schema: unknown): VariantGroups['parts'] {
  const isPlainRef =
    isNonEmptyObject(schema) && typeof schema.$ref === 'string' && Object.keys(schema).length === 1;
  return new Map([[isPlainRef ? schema.$ref : schema, schema]]);
}

function collectVariantGroups(
  schema: unknown,
  schemaStore: Record<string, SchemaEntry>,
  refSiblingsApply = false,
  openRefs: ReadonlySet<string> = new Set(),
  seenRefs: Set<string> = new Set(),
  openNodes: ReadonlySet<object> = new Set(),
): VariantGroups {
  const opaque: VariantGroups = { parts: opaquePart(schema), oneOf: [], anyOf: [] };
  if (!isNonEmptyObject(schema) || openNodes.has(schema)) return opaque;

  if (typeof schema.$ref === 'string') {
    const { $ref: _ref, ...siblings } = schema;
    const id = refPointerToStoreId(schema.$ref);
    const target = schemaStore[id]?.data;
    if (!target || containsItself(target)) return opaque;
    const siblingParts = new Map(
      refSiblingsApply && isNonEmptyObject(siblings) ? [[schema, siblings]] : [],
    );
    if (openRefs.has(id) || seenRefs.has(id)) return { parts: siblingParts, oneOf: [], anyOf: [] };
    seenRefs.add(id);
    const groups = collectVariantGroups(
      target,
      schemaStore,
      refSiblingsApply,
      new Set([...openRefs, id]),
      seenRefs,
      openNodes,
    );
    if (countVariantGroups(groups) === 0) return opaque;
    return { ...groups, parts: new Map([...groups.parts, ...siblingParts]) };
  }

  const { allOf, oneOf, anyOf, ...own } = schema;
  if (getDiscriminator(schema) && declaresOwnVariants(schema)) return opaque;
  const insideAllOf = new Set([...openNodes, schema]);
  const members = (Array.isArray(allOf) ? allOf : []).map((part) =>
    collectVariantGroups(part, schemaStore, refSiblingsApply, openRefs, seenRefs, insideAllOf),
  );
  const ownGroup = (list: unknown): VariantGroup[] =>
    Array.isArray(list) && list.length > 0 ? [{ list, openRefs }] : [];
  return {
    parts: new Map([
      ...members.flatMap(({ parts }) => [...parts]),
      ...(isNonEmptyObject(own) ? [[schema, own] as const] : []),
    ]),
    oneOf: [...members.flatMap((member) => member.oneOf), ...ownGroup(oneOf)],
    anyOf: [...members.flatMap((member) => member.anyOf), ...ownGroup(anyOf)],
  };
}

function countVariantGroups({ oneOf, anyOf }: VariantGroups): number {
  return oneOf.length + anyOf.length;
}

function hasSeveralVariantGroups(
  schema: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
): boolean {
  return countVariantGroups(collectVariantGroups(schema, schemaStore)) > 1;
}

/** Drops the picks of inner groups, which the suffix match of `resolveActiveVariantIndex` also finds. */
function withoutInnerPicks(
  activeOneOf: Record<string, number> | undefined,
  stateKey: string,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(activeOneOf ?? {}).filter(
      ([key]) => !key.endsWith(stateKey) || !/&oneof=\d+\/?$/.test(key.slice(0, -stateKey.length)),
    ),
  );
}

function selectVariantOfEachGroup(
  schema: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
  path: string[],
  activeOneOf: Record<string, number> | undefined,
  refSiblingsApply: boolean,
): { root: Record<string, unknown>; parts: unknown[]; path: string[] } | undefined {
  let pending = collectVariantGroups(schema, schemaStore, refSiblingsApply);
  if (countVariantGroups(pending) < 2) return undefined;

  let optionPath = path;
  let expanded = 0;
  for (let kind = nextVariantGroupKind(pending); kind; kind = nextVariantGroupKind(pending)) {
    const [{ list, openRefs }] = pending[kind];
    const axis = buildOneOfAxis(list, {}, schemaStore, optionPath, kind);
    const idx = axis
      ? resolveActiveVariantIndex(axis, undefined, withoutInnerPicks(activeOneOf, axis.stateKey))
      : 0;
    const option: VariantGroups =
      expanded++ < MAX_EXPANDED_VARIANT_OPTIONS
        ? collectVariantGroups(list[idx], schemaStore, refSiblingsApply, openRefs)
        : { parts: opaquePart(list[idx]), oneOf: [], anyOf: [] };
    pending = {
      parts: new Map([...pending.parts, ...option.parts]),
      ...afterVariantPick(pending, kind, option),
    };
    optionPath = appendVariantSuffix(optionPath, `&oneof=${idx}`);
  }

  const rootKeys = ['type', 'xml', ...SAMPLED_VALUE_KEYS].filter(
    (key) => schema[key] !== undefined,
  );
  return {
    root: Object.fromEntries(rootKeys.map((key) => [key, schema[key]])),
    parts: [...pending.parts.values()],
    path: optionPath,
  };
}

const RESTRICTING_KEYS = ['const', 'enum'];
const SAMPLED_VALUE_KEYS = [...RESTRICTING_KEYS, 'example', 'examples', 'default'];

function pinsValue(
  schema: unknown,
  propertyName: string | undefined,
  schemaStore: Record<string, SchemaEntry>,
  keys: string[] = SAMPLED_VALUE_KEYS,
  seen: Set<object> = new Set(),
  mappingKey?: string,
): boolean {
  const data = derefPointerFromStore(schema, schemaStore);
  if (!data) return isNonEmptyObject(schema) && typeof schema.$ref === 'string';
  if (seen.has(data)) return false;
  seen.add(data);
  const allowsKey =
    mappingKey !== undefined && Array.isArray(data.enum) && data.enum.includes(mappingKey);
  const pins = (node: unknown, name: string | undefined) =>
    pinsValue(node, name, schemaStore, keys, seen, mappingKey);
  const pinned =
    propertyName === undefined
      ? keys.some((key) => data[key] !== undefined && !(key === 'enum' && allowsKey)) ||
        [data.oneOf, data.anyOf].some(
          (members) =>
            Array.isArray(members) &&
            members.length > 0 &&
            members.every((member) => pins(member, undefined)),
        )
      : isNonEmptyObject(data.properties) && pins(data.properties[propertyName], undefined);
  return (
    pinned || (Array.isArray(data.allOf) && data.allOf.some((part) => pins(part, propertyName)))
  );
}

function stampKey(
  option: { schemaId: string; mappingKey?: string },
  propertyName: string,
  hostData: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
): string | undefined {
  const variantData = schemaStore[option.schemaId]?.data;
  const seen = new Set([hostData]);
  return pinsValue(
    variantData,
    propertyName,
    schemaStore,
    RESTRICTING_KEYS,
    seen,
    option.mappingKey,
  )
    ? undefined
    : option.mappingKey;
}

function rootAxisForSchemaData(
  schemaData: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
  parentPath: string[],
): SchemaVariantAxis | undefined {
  const discriminator = findEffectiveDiscriminator(schemaData, schemaStore);
  if (discriminator) {
    const axis = buildDiscriminatorAxis(discriminator, schemaStore, parentPath);
    if (axis && axis.options.length > 0) return axis;

    // Mapping-less: options come from the declaring node's variant list, keyed like the switcher.
    const variantsNode = discriminator.variantsNode ?? schemaData;
    for (const kind of ['oneOf', 'anyOf'] as const) {
      const list = variantsNode[kind];
      if (!Array.isArray(list) || list.length === 0) continue;
      const listAxis = buildOneOfAxis(list, variantsNode, schemaStore, parentPath, kind);
      if (listAxis && listAxis.options.length > 0) {
        if (Object.keys(discriminator.mapping).length === 0) {
          const property = discriminator.propertyName;
          for (const option of listAxis.options) {
            if (!option.schemaId.startsWith('components/schemas/')) continue;
            const key = option.schemaId.slice('components/schemas/'.length);
            const optionData = schemaStore[option.schemaId]?.data;
            const seen = new Set([variantsNode]);
            if (
              !pinsValue(schemaData, property, schemaStore, RESTRICTING_KEYS, undefined, key) &&
              !pinsValue(optionData, property, schemaStore, SAMPLED_VALUE_KEYS, seen, key)
            ) {
              option.mappingKey = key;
            }
          }
        }
        return {
          ...listAxis,
          kind: 'discriminator',
          localPart: discriminator.propertyName,
          stateKey: buildVariantStateKey(parentPath, discriminator.propertyName),
        };
      }
    }
  }

  if (hasSeveralVariantGroups(schemaData, schemaStore)) return undefined;

  if (Array.isArray(schemaData.oneOf) && schemaData.oneOf.length > 0) {
    const axis = buildOneOfAxis(schemaData.oneOf, schemaData, schemaStore, parentPath, 'oneOf');
    if (axis && axis.options.length > 0) return axis;
  }

  if (Array.isArray(schemaData.anyOf) && schemaData.anyOf.length > 0) {
    const axis = buildOneOfAxis(schemaData.anyOf, schemaData, schemaStore, parentPath, 'anyOf');
    if (axis && axis.options.length > 0) return axis;
  }

  return undefined;
}

export function collectNestedVariantAxes(
  schemaData: Record<string, unknown> | undefined,
  schemaStore: Record<string, SchemaEntry>,
  out: SchemaVariantAxis[] = [],
  visitedRefs: Set<string> = new Set(),
  path: string[] = [],
): SchemaVariantAxis[] {
  // The sampler returns a schema's own example as is, so no variant below it changes the sample.
  if (
    !schemaData ||
    schemaData.example !== undefined ||
    (Array.isArray(schemaData.examples) && schemaData.examples.length > 0)
  ) {
    return out;
  }

  const addAxis = (axis: SchemaVariantAxis | undefined): void => {
    if (!axis || axis.options.length <= 1) return;
    const isKnown = out.some(
      (known) =>
        known.stateKey === axis.stateKey &&
        known.options.every(
          ({ schemaId, label }, index) =>
            schemaId === axis.options[index]?.schemaId && label === axis.options[index]?.label,
        ),
    );
    if (!isKnown) out.push(axis);
  };

  const walkChild = (value: unknown, childPath: string[] = path): void => {
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;

    if (typeof record.$ref === 'string') {
      const refId = refPointerToStoreId(record.$ref);
      if (visitedRefs.has(refId)) return;
      visitedRefs.add(refId);
      const refData = schemaStore[refId]?.data;
      if (!refData || containsItself(refData)) return;
      addAxis(rootAxisForSchemaData(refData, schemaStore, childPath));
      collectNestedVariantAxes(refData, schemaStore, out, visitedRefs, childPath);
      return;
    }

    addAxis(rootAxisForSchemaData(record, schemaStore, childPath));
    collectNestedVariantAxes(record, schemaStore, out, visitedRefs, childPath);
  };

  const properties = schemaData.properties;
  if (properties && typeof properties === 'object') {
    for (const [propName, candidate] of Object.entries(properties as Record<string, unknown>)) {
      walkChild(candidate, [...path, propName]);
    }
  }

  const itemPath = path.length > 0 ? [...path.slice(0, -1), `${path[path.length - 1]}[]`] : path;
  walkChild(schemaData.items, itemPath);

  for (const compositionKey of ['oneOf', 'anyOf', 'allOf'] as const) {
    const composition = schemaData[compositionKey];
    if (Array.isArray(composition)) {
      for (const candidate of composition) {
        walkChild(candidate, path);
      }
    }
  }

  return out;
}

export function findSchemaVariantAxis(
  schemaId: string,
  schemaStore: Record<string, SchemaEntry>,
  { includeNested = false }: { includeNested?: boolean } = {},
): SchemaVariantAxis | undefined {
  const entry = schemaStore[schemaId];
  if (!entry || containsItself(entry.data)) return undefined;

  const rootAxis = rootAxisForSchemaData(entry.data, schemaStore, []);
  if (rootAxis && rootAxis.options.length > 0) return rootAxis;

  if (!includeNested || hasSeveralVariantGroups(entry.data, schemaStore)) return undefined;

  const [first, ...rest] = collectNestedVariantAxes(entry.data, schemaStore);
  if (!first || rest.length === 0) return first;
  const reached = new Set(
    collectVariantLeaves(first, schemaStore).flatMap(({ picks }) =>
      picks.slice(1).flatMap(({ axis }) => axis.options.map((option) => option.schemaId)),
    ),
  );
  const path = first.parentPath.join('/');
  return rest.every(
    (axis) =>
      axis.parentPath.join('/') === path &&
      axis.options.every((option) => reached.has(option.schemaId)),
  )
    ? first
    : undefined;
}

export function resolveActiveVariantIndex(
  axis: SchemaVariantAxis,
  activeDiscriminator?: Record<string, number>,
  activeOneOf?: Record<string, number>,
): number {
  const stateRecord = axis.kind === 'discriminator' ? activeDiscriminator : activeOneOf;
  if (!stateRecord) return 0;

  const direct = stateRecord[axis.stateKey];
  if (direct !== undefined && direct >= 0 && direct < axis.options.length) {
    return direct;
  }

  // Switcher keys are not absolute paths: shallow rows drop leading ancestors
  // (`type/One of:` for `rating/type/One of:`); $ref'd roots gain them.
  const matches = Object.entries(stateRecord).filter(
    ([key]) =>
      (key.endsWith(`/${axis.stateKey}`) ||
        // `&d=0/style` is stored as `drink&d=0/style` when the host sits below a property
        (axis.stateKey.startsWith('&') && key.endsWith(axis.stateKey)) ||
        // A bare `One of:` is a root switcher's key — never a suffix of nested axes.
        (key.includes('/') && axis.stateKey.endsWith(`/${key}`))) &&
      // A key below `&oneof=N` is the state of a switcher inside option N of the switcher above
      // the marker: it counts while that option is selected, and never for that switcher itself.
      [...key.matchAll(ONE_OF_SCOPE_MARKER)].every((marker) => {
        const parent = key.slice(0, marker.index);
        const oneOfKey = buildVariantStateKey([parent], ONE_OF_LOCAL_PART);
        const anyOfKey = buildVariantStateKey([parent], ANY_OF_LOCAL_PART);
        const selected = activeOneOf?.[oneOfKey] ?? activeOneOf?.[anyOfKey] ?? 0;
        return (
          selected === Number(marker[1]) && axis.stateKey !== oneOfKey && axis.stateKey !== anyOfKey
        );
      }),
  );
  if (matches.length === 1) {
    const [, idx] = matches[0];
    if (idx >= 0 && idx < axis.options.length) return idx;
  }

  return 0;
}

export type SchemaVariantPick = { axis: SchemaVariantAxis; idx: number; implied?: boolean };

export type SchemaVariantLeaf = SchemaVariantOption & {
  key: string;
  /** The option to select on each axis, outermost first. */
  picks: SchemaVariantPick[];
};

type VariantState = {
  activeDiscriminator?: Record<string, number>;
  activeOneOf?: Record<string, number>;
};

const LEAF_LABEL_SEPARATOR = ' / ';

function declaresOwnVariants(data: Record<string, unknown>): boolean {
  return Array.isArray(data.oneOf) || Array.isArray(data.anyOf);
}

/**
 * Whether the store rewrite samples `hostData` as the selected variant merged with the
 * host's own keywords: the host declares the axis itself (not through an inherited
 * discriminator), and the variant is not a discriminator host whose own variant would be lost.
 */
export function samplesVariantThroughHost(
  hostData: Record<string, unknown> | undefined,
  variantData: Record<string, unknown> | undefined,
): boolean {
  if (!hostData || !variantData || getDiscriminator(variantData)) return false;
  return declaresVariantAxis(hostData);
}

/** Whether the sampler store rewrites this host: it declares the axis rather than inheriting it. */
export function declaresVariantAxis(hostData: Record<string, unknown> | undefined): boolean {
  return (
    !!hostData && (declaresOwnVariants(hostData) || Boolean(getDiscriminator(hostData)?.mapping))
  );
}

function hasStoredOptions(axis: SchemaVariantAxis): boolean {
  return axis.options.length > 1 && axis.options.every((option) => option.schemaId);
}

function optionLeaf(
  axis: SchemaVariantAxis,
  option: SchemaVariantOption,
  idx: number,
): SchemaVariantLeaf {
  return { ...option, key: option.schemaId || option.label, picks: [{ axis, idx }] };
}

function addOuterOption(outer: SchemaVariantLeaf, inner: SchemaVariantLeaf): SchemaVariantLeaf {
  const [first] = inner.picks;
  return {
    ...inner,
    label: first.implied
      ? `${outer.label}${inner.label.slice(first.axis.options[first.idx].label.length)}`
      : `${outer.label}${LEAF_LABEL_SEPARATOR}${inner.label}`,
    key: `${outer.key}${LEAF_LABEL_SEPARATOR}${inner.key}`,
    isDeprecated: outer.isDeprecated || inner.isDeprecated,
    picks: [...outer.picks, ...inner.picks],
  };
}

/** The field path of the fields and switchers inside option `idx` of `axis`, as the panel has it. */
function optionPath(axis: SchemaVariantAxis, idx: number): string[] {
  const marker = axis.kind === 'discriminator' ? `&d=${idx}` : `&oneof=${idx}`;
  return appendVariantSuffix(axis.parentPath, marker);
}

function nestedAxisOf(
  axis: SchemaVariantAxis,
  option: SchemaVariantOption,
  idx: number,
  schemaStore: Record<string, SchemaEntry>,
  visited: ReadonlySet<string>,
): SchemaVariantAxis | undefined {
  const data = schemaStore[option.schemaId]?.data;
  if (!data || visited.has(option.schemaId) || !declaresOwnVariants(data)) return undefined;

  const nested = rootAxisForSchemaData(data, schemaStore, optionPath(axis, idx));
  return nested && hasStoredOptions(nested) ? nested : undefined;
}

function collectVariantLeaves(
  axis: SchemaVariantAxis,
  schemaStore: Record<string, SchemaEntry>,
  visited: ReadonlySet<string> = new Set(),
): SchemaVariantLeaf[] {
  return axis.options.flatMap((option, idx) => {
    const leaf = optionLeaf(axis, option, idx);
    const nested = nestedAxisOf(axis, option, idx, schemaStore, visited);
    if (!nested) return [leaf];

    const children = collectVariantLeaves(
      nested,
      schemaStore,
      new Set([...visited, option.schemaId]),
    );
    const sharesValue =
      axis.kind === 'discriminator' &&
      nested.kind === 'discriminator' &&
      nested.localPart === axis.localPart &&
      option.mappingKey;
    const childrenWhere = (match: (child: SchemaVariantOption) => boolean) =>
      children.filter(({ picks: [first] }) => match(first.axis.options[first.idx]));
    const matching = childrenWhere((child) => child.mappingKey === option.mappingKey);
    const reachable = !sharesValue
      ? []
      : matching.length > 0
        ? matching
        : childrenWhere((child) => !!child.isDefaultMapping);
    for (const child of reachable) child.picks[0] = { ...child.picks[0], implied: true };
    return (reachable.length > 0 ? reachable : children).map((child) =>
      addOuterOption(leaf, child),
    );
  });
}

/** The variants of `schemaId`, in picker order; each leaf `label` is unique among them. */
export function findSchemaVariantLeaves(
  schemaId: string,
  schemaStore: Record<string, SchemaEntry>,
  options?: { includeNested?: boolean },
): SchemaVariantLeaf[] | undefined {
  const axis = findSchemaVariantAxis(schemaId, schemaStore, options);
  if (!axis) return undefined;
  const leaves = collectVariantLeaves(axis, schemaStore, new Set([schemaId]));
  const labels = new Set<string>();
  for (const leaf of leaves) {
    const base = leaf.label;
    for (let n = 2; labels.has(leaf.label); n++) leaf.label = `${base} (${n})`;
    labels.add(leaf.label);
  }
  return leaves;
}

/**
 * A variant picked inside another variant, merged with each host on its path, innermost first,
 * each discriminator value stamped. For `Beverage → Coffee → Espresso`: `Espresso` + `Coffee`
 * keywords + `style: espresso` + `Beverage` keywords + `kind: coffee`.
 */
function mergeNestedVariantWithHosts(
  hostId: string,
  nested: SchemaVariantLeaf,
  schemaStore: Record<string, SchemaEntry>,
): Record<string, unknown> | undefined {
  let schema = schemaStore[nested.schemaId]?.data;
  const stamped = new Set<string>();
  for (let level = nested.picks.length - 1; schema && level >= 0; level--) {
    const { axis, idx } = nested.picks[level];
    const outer = nested.picks[level - 1];
    const levelHostId = outer ? outer.axis.options[outer.idx].schemaId : hostId;
    const levelHost = schemaStore[levelHostId]?.data;
    if (!levelHost) return undefined;
    const merged = mergeHostSiblings(schema, levelHostId, levelHost);
    const option = axis.options[idx];
    const mappingKey =
      axis.kind === 'discriminator' && !stamped.has(axis.localPart)
        ? stampKey(option, axis.localPart, levelHost, schemaStore)
        : undefined;
    schema = injectDiscriminatorEnum(merged, axis.localPart, mappingKey);
    if (
      axis.kind === 'discriminator' &&
      (mappingKey || pinsValue(schemaStore[option.schemaId]?.data, axis.localPart, schemaStore))
    ) {
      stamped.add(axis.localPart);
    }
  }
  return schema;
}

/** The state fields selecting `picks` changes: each axis writes to the record its kind owns. */
export function withVariantPicks(
  state: VariantState,
  picks: readonly SchemaVariantPick[],
): VariantState {
  const next: VariantState = {};
  for (const { axis, idx } of picks) {
    const field = axis.kind === 'discriminator' ? 'activeDiscriminator' : 'activeOneOf';
    next[field] = { ...(next[field] ?? state[field]), [axis.stateKey]: idx };
  }
  return next;
}

function withoutVariantScopedKeys(
  record: Record<string, number> | undefined,
): Record<string, number> | undefined {
  return record && Object.fromEntries(Object.entries(record).filter(([key]) => key[0] !== '&'));
}

function isPickActive({ axis, idx, implied }: SchemaVariantPick, state: VariantState): boolean {
  return (
    implied || resolveActiveVariantIndex(axis, state.activeDiscriminator, state.activeOneOf) === idx
  );
}

export function resolveActiveVariantLeafIndex(
  leaves: SchemaVariantLeaf[],
  activeDiscriminator?: Record<string, number>,
  activeOneOf?: Record<string, number>,
): number {
  const state: VariantState = { activeDiscriminator, activeOneOf };
  const rootState: VariantState = {
    activeDiscriminator: withoutVariantScopedKeys(activeDiscriminator),
    activeOneOf: withoutVariantScopedKeys(activeOneOf),
  };
  const idx = leaves.findIndex((leaf) =>
    leaf.picks.every((pick) => isPickActive(pick, pick.axis.parentPath.length ? state : rootState)),
  );
  return Math.max(idx, 0);
}

function resolveActiveVariantOption(
  schemaId: string,
  schemaStore: Record<string, SchemaEntry>,
  activeDiscriminator?: Record<string, number>,
  activeOneOf?: Record<string, number>,
): SchemaVariantOption | undefined {
  const axis = findSchemaVariantAxis(schemaId, schemaStore);
  if (!axis) return undefined;

  const activeIdx = resolveActiveVariantIndex(axis, activeDiscriminator, activeOneOf);
  const active = axis.options[activeIdx] ?? axis.options[0];
  if (!active?.schemaId || !schemaStore[active.schemaId]) return undefined;
  return active;
}

// Array items are keyed with a `[]` suffix on the parent segment, same as ArrayRenderer.
function itemsPath(path: string[]): string[] {
  if (path.length === 0) return path;
  return [...path.slice(0, -1), `${path[path.length - 1]}[]`];
}

/**
 * The variant spread over the host; keywords both declare apply together, not variant-only.
 * A `$ref` variant whose host has keywords the sampler reads becomes an `allOf` member where
 * keywords next to a `$ref` do not apply (Swagger 2.0, OpenAPI 3.0). The host's type and sample
 * value stay at the root, where the sampler reads them first.
 */
function mergeVariantIntoHost(
  host: Record<string, unknown>,
  variant: Record<string, unknown>,
  refSiblingsApply: boolean,
): Record<string, unknown> {
  if (
    !refSiblingsApply &&
    typeof variant.$ref === 'string' &&
    [...SAMPLED_HOST_KEYS, ...SAMPLED_VALUE_KEYS, 'readOnly', 'writeOnly'].some(
      (key) => host[key] !== undefined,
    )
  ) {
    const root = ['type', ...SAMPLED_VALUE_KEYS].filter((key) => host[key] !== undefined);
    return { ...Object.fromEntries(root.map((key) => [key, host[key]])), allOf: [host, variant] };
  }
  const merged = { ...host, ...variant };
  if (isNonEmptyObject(host.properties) && isNonEmptyObject(variant.properties)) {
    merged.properties = { ...host.properties, ...variant.properties };
  }
  if (Array.isArray(host.required) && Array.isArray(variant.required)) {
    merged.required = [...new Set([...host.required, ...variant.required])];
  }
  if (Array.isArray(host.allOf) && Array.isArray(variant.allOf)) {
    merged.allOf = [...host.allOf, ...variant.allOf];
  }
  return merged;
}

function collapseDiscriminatorHost(
  node: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
  path: string[],
  activeDiscriminator?: Record<string, number>,
  activeOneOf?: Record<string, number>,
): Record<string, unknown> | undefined {
  const discriminator = getDiscriminator(node);
  if (!discriminator?.propertyName) return undefined;

  const axis = rootAxisForSchemaData(node, schemaStore, path);
  if (!axis) return undefined;
  const activeIdx = resolveActiveVariantIndex(axis, activeDiscriminator, activeOneOf);
  const active = axis.options[activeIdx] ?? axis.options[0];
  if (!active?.schemaId || !schemaStore[active.schemaId]) return undefined;

  const { oneOf: _o, anyOf: _a, discriminator: _d, ...siblings } = node;
  const variant = { allOf: [{ $ref: `${REF_PREFIX}${active.schemaId}` }] };
  return {
    ...siblings,
    ...injectDiscriminatorEnum(
      variant,
      discriminator.propertyName,
      stampKey(active, discriminator.propertyName, node, schemaStore),
    ),
  };
}

/**
 * Deep-collapse inline nested variant axes to the active option so generated
 * samples follow the switcher: oneOf/anyOf collapse to the active branch
 * (default 0) — so null branches sample as `null`: the sampler turns any
 * surviving `oneOf: [{type: 'null'}]` wrapper into `{}` — and inline
 * discriminator hosts collapse to the active variant with its mapping key
 * stamped. Returns a structural clone, or `{}` for a schema that contains itself without a
 * `$ref`: it is invalid and has no sample.
 */
export function applyActiveVariantsToSchema({
  schema,
  schemaStore,
  activeDiscriminator,
  activeOneOf,
  openapiVersion,
  dialect,
  path = [],
}: {
  schema: Record<string, unknown>;
  schemaStore: Record<string, SchemaEntry>;
  activeDiscriminator?: Record<string, number>;
  activeOneOf?: Record<string, number>;
  openapiVersion?: string;
  /** The dialect of the store entry that `schema` belongs to. */
  dialect?: SchemaEntry['dialect'];
  /** The field path of `schema` when it is the selected option of the switcher of the panel. */
  path?: string[];
}): Record<string, unknown> {
  if (containsItself(schema)) return {};
  activeOneOf = picksOfSelectedOptions(activeOneOf, activeDiscriminator);
  const refSiblingsApply = openapiAppliesRefSiblings(openapiVersion);
  const collapse = (value: unknown, path: string[], isEntryRoot = false): unknown => {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((item) => collapse(item, path));

    const node = value as Record<string, unknown>;
    // Ref targets collapse as their own store entries.
    if (typeof node.$ref === 'string') return node;

    if (!isEntryRoot) {
      const host = collapseDiscriminatorHost(
        node,
        schemaStore,
        path,
        activeDiscriminator,
        activeOneOf,
      );
      if (host) return collapse(host, path);
    }

    const selected = selectVariantOfEachGroup(
      node,
      schemaStore,
      path,
      activeOneOf,
      refSiblingsApply,
    );
    if (selected) return { ...selected.root, allOf: collapse(selected.parts, selected.path) };

    if (!getDiscriminator(node)) {
      for (const kind of ['oneOf', 'anyOf'] as const) {
        const list = node[kind];
        if (!Array.isArray(list) || list.length === 0) continue;

        const axis = buildOneOfAxis(list, node, schemaStore, path, kind);
        const activeIdx = axis ? resolveActiveVariantIndex(axis, undefined, activeOneOf) : 0;
        const variant = list[activeIdx] ?? list[0];
        if (!isNonEmptyObject(variant)) continue;

        // Spread, not allOf-wrap: allOf-merging a null variant brings the `{}` bug back.
        const { oneOf: _o, anyOf: _a, ...siblings } = node;
        return collapse(
          mergeVariantIntoHost(siblings, variant, refSiblingsApply),
          appendVariantSuffix(path, `&oneof=${list[activeIdx] ? activeIdx : 0}`),
        );
      }
    }

    // Same path rules as collectNestedVariantAxes, so axis keys match switcher state.
    const next: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(node)) {
      if (key === 'properties' && isNonEmptyObject(child)) {
        const props: Record<string, unknown> = {};
        for (const [propName, propSchema] of Object.entries(child)) {
          props[propName] = collapse(propSchema, [...path, propName]);
        }
        if (dialect === schemaDialect.PROTOBUF) keepOneProtoOneofMember(props, path, activeOneOf);
        next[key] = props;
      } else if (key === 'items') {
        next[key] = collapse(child, itemsPath(path));
      } else if (key === 'allOf' || key === 'oneOf' || key === 'anyOf') {
        next[key] = collapse(child, path);
      } else {
        next[key] = child;
      }
    }
    return Array.isArray(next.allOf)
      ? preserveAllOfPropertySchemas(
          next,
          schemaStore,
          refSiblingsApply,
          (inlined) => collapse(inlined, path) as Record<string, unknown>,
        )
      : next;
  };

  return collapse(schema, path, true) as Record<string, unknown>;
}

/** proto3 JSON sets at most one member of a oneof (`x-proto-oneof`): keep the selected one. */
function keepOneProtoOneofMember(
  props: Record<string, unknown>,
  path: string[],
  activeOneOf?: Record<string, number>,
): void {
  const groups = new Map<string, string[]>();
  for (const [name, schema] of Object.entries(props)) {
    const group = isNonEmptyObject(schema) ? schema['x-proto-oneof'] : undefined;
    if (typeof group === 'string') groups.set(group, [...(groups.get(group) ?? []), name]);
  }
  for (const [group, members] of groups) {
    const localPart = `oneof ${group}`;
    const axis: SchemaVariantAxis = {
      kind: 'oneOf',
      localPart,
      parentPath: path,
      stateKey: buildVariantStateKey(path, localPart),
      options: members.map((label) => ({ label, schemaId: '' })),
    };
    const keep = members[resolveActiveVariantIndex(axis, undefined, activeOneOf)];
    for (const member of members) {
      if (member !== keep) delete props[member];
    }
  }
}

/**
 * openapi-sampler cuts circular $refs with `getResultForCircular(inferType(referenced))`,
 * which samples `{}` only when the referenced schema's top level infers as an object.
 * Variant rewrites replace an object host (`type: 'object'`) with an allOf-rooted
 * variant that carries no top-level `type`, so a back-reference into the host would
 * sample as `null` where sampling the raw spec gives `{}`. Keep the host's
 * declared type on the rewritten entry, or the selected variant's when the host
 * declares none: discriminator variants allOf-inherit the host, and a `type`
 * sibling of oneOf/anyOf constrains every variant, so the effective type is
 * unchanged either way.
 */
function preserveHostType(
  rewritten: Record<string, unknown>,
  hostData: Record<string, unknown>,
  variantData: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const type = hostData.type ?? variantData?.type;
  if (rewritten.type !== undefined || type === undefined) return rewritten;
  return { ...rewritten, type };
}

/** The entry with its own variant axis set to the active option, or `data` itself when it declares none. */
function rewriteEntryRoot(
  id: string,
  data: Record<string, unknown>,
  schemaStore: Record<string, SchemaEntry>,
  activeDiscriminator?: Record<string, number>,
  activeOneOf?: Record<string, number>,
): Record<string, unknown> {
  const leaves = declaresVariantAxis(data) ? findSchemaVariantLeaves(id, schemaStore) : undefined;
  const leaf = leaves?.[resolveActiveVariantLeafIndex(leaves, activeDiscriminator, activeOneOf)];
  const nestedLeaf =
    leaf && leaf.picks.length > 1 && mergeNestedVariantWithHosts(id, leaf, schemaStore);
  if (nestedLeaf) {
    return preserveHostType(nestedLeaf, data, schemaStore[leaf.schemaId]?.data);
  }
  const discriminator = getDiscriminator(data);
  if (
    discriminator?.propertyName &&
    (discriminator.mapping || Array.isArray(data.oneOf) || Array.isArray(data.anyOf))
  ) {
    const active = resolveActiveVariantOption(id, schemaStore, activeDiscriminator, activeOneOf);
    const variantData =
      active && active.schemaId !== id ? schemaStore[active.schemaId]?.data : undefined;
    if (!variantData) return data;
    const merged = mergeHostSiblings(variantData, id, data);
    return preserveHostType(
      injectDiscriminatorEnum(
        merged,
        discriminator.propertyName,
        active && stampKey(active, discriminator.propertyName, data, schemaStore),
      ),
      data,
      variantData,
    );
  }

  if (hasSeveralVariantGroups(data, schemaStore)) return data;

  for (const compositionKey of ['oneOf', 'anyOf'] as const) {
    const list = data[compositionKey];
    if (!Array.isArray(list)) continue;
    const axis = buildOneOfAxis(list, data, schemaStore, [], compositionKey);
    // Skip single-variant oneOf/anyOf: rewriting `{oneOf: [V]}` to `V` adds no
    // information for the sampler and would just churn the spec stub.
    // Single-mapping discriminators are different (they inherit from the host
    // via allOf), so the discriminator branch above does rewrite them.
    if (!axis || axis.options.length <= 1) continue;

    const activeIdx = resolveActiveVariantIndex(axis, undefined, activeOneOf);
    const activeOption = axis.options[activeIdx] ?? axis.options[0];
    if (!activeOption?.schemaId || !schemaStore[activeOption.schemaId]) continue;

    const variantData = schemaStore[activeOption.schemaId].data;
    return preserveHostType(mergeHostSiblings(variantData, id, data), data, variantData);
  }
  return data;
}

function memoized<T>(compute: (key: string) => T): (key: string) => T {
  const cache = new Map<string, T>();
  return (key) => {
    if (!cache.has(key)) cache.set(key, compute(key));
    return cache.get(key) as T;
  };
}

/**
 * The store as the sampler reads it for one variant selection: every entry's variant axes,
 * nested inline ones too, set to the active options. An entry is resolved on its first read and
 * kept, so the cost follows the schemas a sample reaches, not the size of the store.
 */
export function applyActiveVariantsToStore({
  schemaStore,
  activeDiscriminator,
  activeOneOf,
  openapiVersion,
}: {
  schemaStore: Record<string, SchemaEntry>;
  activeDiscriminator?: Record<string, number>;
  activeOneOf?: Record<string, number>;
  openapiVersion?: string;
}): Record<string, Record<string, unknown>> {
  activeOneOf = picksOfSelectedOptions(activeOneOf, activeDiscriminator);
  const dataOf = (id: string): Record<string, unknown> | undefined => schemaStore[id]?.data;
  const rootOf = memoized((id) => {
    const data = dataOf(id);
    return data && rewriteEntryRoot(id, data, schemaStore, activeDiscriminator, activeOneOf);
  });
  // The root rewrite only covers entry roots; nested inline oneOf/anyOf and
  // discriminator hosts must collapse too, or samples are stuck on branch 0.
  const collapsedOf = memoized((id) => {
    const root = rootOf(id);
    return (
      root &&
      applyActiveVariantsToSchema({
        schema: root,
        schemaStore,
        activeDiscriminator,
        activeOneOf,
        openapiVersion,
        dialect: schemaStore[id]?.dialect,
      })
    );
  });
  const copies = new Set<string>();
  const retarget = memoized((ref) => {
    const host = subPathRefHost(ref, schemaStore);
    if (
      !host ||
      (rootOf(host) === dataOf(host) &&
        (resolveStorePointer(ref, collapsedOf) || !resolveStorePointer(ref, dataOf)))
    ) {
      return undefined;
    }
    copies.add(originalHostId(host));
    return `${REF_PREFIX}${originalHostId(host)}${refPointerToStoreId(ref).slice(host.length)}`;
  });
  const entryOf = memoized((id): Record<string, unknown> | undefined => {
    const host = dataOf(id) ? undefined : copiedHostId(id);
    const data = host ? dataOf(host) : collapsedOf(id);
    return data && (retargetHostPointers(data, resolved) as Record<string, unknown>);
  });

  const resolved = new Proxy<Record<string, Record<string, unknown>>>(
    {},
    {
      get: (_, id) => (typeof id === 'string' ? entryOf(id) : undefined),
      has: (_, id) => typeof id === 'string' && entryOf(id) !== undefined,
      ownKeys: () => [
        ...new Set([...Object.keys(schemaStore).filter((id) => dataOf(id)), ...copies]),
      ],
      getOwnPropertyDescriptor: (_, id) => {
        const value = typeof id === 'string' ? entryOf(id) : undefined;
        return value && { value, writable: true, enumerable: true, configurable: true };
      },
    },
  );
  retargetersByResolved.set(resolved, retarget);
  return resolved;
}

const REF_PREFIX = '#/';

/**
 * Bake the selected option's mapping key as an enum on the discriminator
 * property so the sampler emits it directly. This propagates through nested
 * discriminator references too (sampler resolves them via the rewritten spec
 * stub), so callers don't need a recursive post-walk to stamp nested values.
 *
 * Options without a mapping key — the 'Default mapping' selection, and variants
 * that pin the property themselves — stay unstamped.
 */
function injectDiscriminatorEnum(
  schema: Record<string, unknown>,
  propertyName: string,
  mappingKey: string | undefined,
): Record<string, unknown> {
  if (!mappingKey) return schema;
  const enumChunk = {
    properties: { [propertyName]: { enum: [mappingKey] } },
  };
  if (Array.isArray(schema.allOf)) {
    return { ...schema, allOf: [...schema.allOf, enumChunk] };
  }
  return withRootXml({ allOf: [schema, enumChunk] }, schema);
}

function hostRefCandidates(hostId: string): string[] {
  const refs = new Set<string>([`${REF_PREFIX}${hostId}`]);
  if (!hostId.startsWith('components/schemas/')) {
    refs.add(`${REF_PREFIX}components/schemas/${hostId}`);
  } else {
    refs.add(`${REF_PREFIX}${hostId.replace('components/schemas/', '')}`);
  }
  return Array.from(refs);
}

/** Host keywords shared by every variant; a host sample value describes one variant only. */
function hostKeywordsForVariants(hostData: Record<string, unknown>): Record<string, unknown> {
  const {
    discriminator: _d,
    oneOf: _o,
    anyOf: _a,
    example: _e,
    examples: _es,
    default: _df,
    ...rest
  } = hostData;
  return rest;
}

const ANNOTATION_ONLY_HOST_KEYS = new Set(['type', 'title', 'description']);
const SAMPLED_HOST_KEYS = [
  'properties',
  'additionalProperties',
  'patternProperties',
  'items',
  'prefixItems',
  'allOf',
  'enum',
  'const',
];

/** The sampler names the XML root element from the top-level `xml`, which an allOf wrapper hides. */
function withRootXml(
  wrapper: Record<string, unknown>,
  wrapped: Record<string, unknown>,
): Record<string, unknown> {
  return wrapped.xml === undefined ? wrapper : { ...wrapper, xml: wrapped.xml };
}

/** The variant with the host keywords applied; host refs inside it are inlined, not followed. */
function mergeHostSiblings(
  variantData: Record<string, unknown>,
  hostId: string,
  hostData: Record<string, unknown>,
): Record<string, unknown> {
  const refs = hostRefCandidates(hostId);
  const host = hostKeywordsForVariants(hostData);
  const hasSiblings = Object.keys(host).some((key) => !ANNOTATION_ONLY_HOST_KEYS.has(key));
  let variant = variantData;
  if (containsRef(variantData, refs)) {
    const sampled = SAMPLED_HOST_KEYS.some((key) => host[key] !== undefined);
    const type = hostData.type ?? variantData.type;
    variant = replaceRefsDeep(variantData, refs, (ref) =>
      sampled ? { ...host } : { ...ref, ...(type !== undefined && { type }) },
    ) as Record<string, unknown>;
    if (!sampled && Array.isArray(variant.allOf)) {
      variant.allOf = variant.allOf.map((part) =>
        isNonEmptyObject(part) && refs.includes(part.$ref as string) ? host : part,
      );
    }
  }
  return inheritsHost(variantData, hostId) || !hasSiblings
    ? variant
    : withRootXml({ allOf: [host, variant] }, variant);
}

const ORIGINAL_HOST_PREFIX = 'components/schemas/__original__';

/** The `components/schemas/` entry a `$ref` points inside of (longest existing store id). */
function subPathRefHost(ref: string, schemaStore: Record<string, SchemaEntry>): string | undefined {
  const target = refPointerToStoreId(ref);
  if (schemaStore[target]) return undefined;
  const segments = target.split('/');
  for (let split = segments.length - 1; split > 0; split--) {
    const id = segments.slice(0, split).join('/');
    if (schemaStore[id]) return id.startsWith('components/schemas/') ? id : undefined;
  }
  return undefined;
}

function originalHostId(hostId: string): string {
  return ORIGINAL_HOST_PREFIX + hostId.slice('components/schemas/'.length);
}

function copiedHostId(id: string): string | undefined {
  return id.startsWith(ORIGINAL_HOST_PREFIX)
    ? `components/schemas/${id.slice(ORIGINAL_HOST_PREFIX.length)}`
    : undefined;
}

const retargetersByResolved = new WeakMap<object, (ref: string) => string | undefined>();

/**
 * `node` with refs into a rewritten host pointed at the untouched `__original__` copy
 * `applyActiveVariantsToStore` keeps in `resolved`: the pointer resolves as written while the
 * host samples the selected variant. A host only the deep collapse changed keeps every ref that
 * still resolves in it.
 */
export function retargetHostPointers(node: unknown, resolved: Record<string, unknown>): unknown {
  const retarget = retargetersByResolved.get(resolved);
  if (!retarget) return node;
  const open = new Set<object>();
  const walk = (value: unknown): unknown => {
    if (!value || typeof value !== 'object' || open.has(value)) return value;
    if (Array.isArray(value)) {
      const items = value.map(walk);
      return items.some((item, i) => item !== value[i]) ? items : value;
    }
    const record = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    let changed = false;
    open.add(record);
    for (const [key, child] of Object.entries(record)) {
      next[key] = walk(child);
      changed ||= next[key] !== child;
    }
    open.delete(record);
    const target = typeof record.$ref === 'string' ? retarget(record.$ref) : undefined;
    if (target) {
      next.$ref = target;
      changed = true;
    }
    return changed ? next : record;
  };
  return walk(node);
}

function inheritsHost(variantData: Record<string, unknown>, hostId: string): boolean {
  const refs = hostRefCandidates(hostId);
  return (
    Array.isArray(variantData.allOf) &&
    variantData.allOf.some((part) => isNonEmptyObject(part) && refs.includes(part.$ref as string))
  );
}

function containsRef(node: unknown, refs: string[], visited = new Set<object>()): boolean {
  if (!node || typeof node !== 'object' || visited.has(node)) return false;
  visited.add(node);
  if (Array.isArray(node)) return node.some((item) => containsRef(item, refs, visited));

  const record = node as Record<string, unknown>;
  if (typeof record.$ref === 'string' && refs.includes(record.$ref)) return true;

  for (const value of Object.values(record)) {
    if (containsRef(value, refs, visited)) return true;
  }
  return false;
}

function replaceRefsDeep(
  node: unknown,
  refs: string[],
  replace: (ref: Record<string, unknown>) => Record<string, unknown>,
  open = new Set<object>(),
): unknown {
  if (!node || typeof node !== 'object' || open.has(node)) return node;
  if (Array.isArray(node)) return node.map((item) => replaceRefsDeep(item, refs, replace, open));

  const record = node as Record<string, unknown>;
  if (typeof record.$ref === 'string' && refs.includes(record.$ref)) {
    return replace(record);
  }

  const next: Record<string, unknown> = {};
  open.add(record);
  for (const [key, value] of Object.entries(record)) {
    next[key] = replaceRefsDeep(value, refs, replace, open);
  }
  open.delete(record);
  return next;
}
