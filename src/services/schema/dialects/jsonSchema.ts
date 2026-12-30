import {
  merge,
  mergePattern as joinPatterns,
  openApiJsonSchemaMergeRules,
} from '@redocly/allof-merge';

import type { MergeResolver, MergeRules } from '@redocly/allof-merge';
import type {
  SchemaProcessorDialect,
  SchemaNode,
  PatternPart,
  Document,
  PropertyType,
  SchemaProcessorOptions,
} from '../../../types/schema.js';
import type { SchemaTreeContext } from '../propertyTreeBuilder.js';

import { schemaKind } from '../../../types/common.js';
import { isDescribedPatterns, isSchemaNode } from '../../../types/schema.js';
import { encodeJsonPointerSegment } from '../../../utils/refPointer.js';
import { reportError } from '../../../telemetry/reportError.js';
import { buildPropertyTree, SUBSCHEMA_KEYWORDS } from '../propertyTreeBuilder.js';

function decodeJsonPointerToken(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~');
}

function jsonPointerTarget(doc: Document, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  const parts = ref.slice(2).split('/').map(decodeJsonPointerToken);
  let current: unknown = doc;
  for (const part of parts) {
    if (!isSchemaNode(current)) return undefined;
    current = current[part];
  }
  return current;
}

function resolveJsonPointerInDocument(doc: Document, ref: string): SchemaNode | undefined {
  const target = jsonPointerTarget(doc, ref);
  return isSchemaNode(target) ? target : undefined;
}

type ResolveState = {
  doc: Document;
  // refs being resolved, outermost first; a ref's index is the depth of its frame
  openRefs: string[];
  // results that hold no stub of an open allOf-cycle target, reused by every later resolution
  resolvedCache: Map<string, unknown>;
  // open ref -> depth of the deepest open allOf-cycle target its result depends on
  dependsOnCycleTarget: Map<string, number>;
  // open allOf-cycle target -> results that embed its stub, valid only while it is open
  scopedResults: Map<string, Map<string, unknown>>;
  // objects being walked; a description object can contain itself
  openNodes: Set<object>;
};

function markDependsOnCycleTarget(state: ResolveState, targetDepth: number): void {
  for (let depth = targetDepth + 1; depth < state.openRefs.length; depth++) {
    const ref = state.openRefs[depth];
    state.dependsOnCycleTarget.set(
      ref,
      Math.max(state.dependsOnCycleTarget.get(ref) ?? -1, targetDepth),
    );
  }
}

function findScopedResult(state: ResolveState, ref: string): unknown {
  for (let depth = 0; depth < state.openRefs.length; depth++) {
    const result = state.scopedResults.get(state.openRefs[depth])?.get(ref);
    if (result !== undefined) {
      // the result embeds a stub of this target, so whatever reuses it depends on the target too
      markDependsOnCycleTarget(state, depth);
      return result;
    }
  }
  return undefined;
}

function rememberResult(
  state: ResolveState,
  ref: string,
  result: SchemaNode,
  cycleTargetDepth: number | undefined,
): void {
  // a result that is itself a cycle stub (a bare alias of an open ref) is right only here
  if (result['x-circular-ref'] !== undefined) return;
  if (cycleTargetDepth === undefined) {
    state.resolvedCache.set(ref, result);
    return;
  }
  const cycleTarget = state.openRefs[cycleTargetDepth];
  const results = state.scopedResults.get(cycleTarget) ?? new Map<string, unknown>();
  results.set(ref, result);
  state.scopedResults.set(cycleTarget, results);
}

function resolveRefSiblings(node: SchemaNode, state: ResolveState): SchemaNode {
  const siblings: SchemaNode = {};
  for (const [key, value] of Object.entries(node)) {
    if (key !== '$ref') siblings[key] = resolveRefs(value, state);
  }
  return siblings;
}

const combinesWithTarget = (key: string): boolean =>
  key !== 'discriminator' && SUBSCHEMA_KEYWORDS.has(key);

function applyRefSiblings(target: SchemaNode, siblings: SchemaNode): SchemaNode {
  const collides = Object.keys(siblings).some((key) => combinesWithTarget(key) && key in target);
  if (!collides) return { ...target, ...siblings };
  const combined: SchemaNode = {};
  const replaceable: SchemaNode = {};
  for (const [key, value] of Object.entries(target)) {
    (combinesWithTarget(key) ? combined : replaceable)[key] = value;
  }
  const { allOf, ...rest } = siblings;
  return { ...replaceable, ...rest, allOf: [combined, ...(Array.isArray(allOf) ? allOf : [])] };
}

function resolveRefs(node: unknown, state: ResolveState, isAllOfPart = false): unknown {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((item) => resolveRefs(item, state, isAllOfPart));
  if (!isSchemaNode(node)) return node;

  if (node.$ref !== undefined) {
    const ref = node.$ref;
    if (typeof ref !== 'string') return node;
    const openRefDepth = state.openRefs.indexOf(ref);
    if (openRefDepth !== -1) {
      // an allOf cycle stub is right only while its target is open; a property cycle stays cacheable
      if (isAllOfPart) markDependsOnCycleTarget(state, openRefDepth);
      const target = resolveJsonPointerInDocument(state.doc, ref);
      if (!isSchemaNode(target)) return { 'x-circular-ref': true };
      // a cycle closing on an allOf part contributes nothing to the merge —
      // the still-open instance higher up already carries the content
      if (isAllOfPart && target.allOf !== undefined) return {};
      const { allOf: _allOf, oneOf: _oneOf, anyOf: _anyOf, ...rest } = target;
      // an allOf stub is merged into the child, so the result stands for no ancestor on its own
      if (isAllOfPart) return { ...rest, 'x-circular-ref': true, 'x-original-ref': ref };
      return {
        ...rest,
        ...resolveRefSiblings(node, state),
        'x-circular-ref': ref,
        'x-original-ref': ref,
      };
    }

    const cachedResult = state.resolvedCache.get(ref);
    const scopedResult = cachedResult === undefined ? findScopedResult(state, ref) : undefined;
    const reusedResult = cachedResult ?? scopedResult;
    if (isSchemaNode(reusedResult)) {
      const reusedNode: SchemaNode = {
        ...applyRefSiblings(reusedResult, resolveRefSiblings(node, state)),
        'x-original-ref': ref,
      };
      if (scopedResult !== undefined) reusedNode['x-allof-cycle'] = true;
      return stampParentRefs(reusedNode, state.doc);
    }

    const target = jsonPointerTarget(state.doc, ref);
    // A `$ref` to the `false` schema allows no value whatever its siblings say; to `true`, only the siblings constrain.
    if (typeof target === 'boolean') return target ? resolveRefSiblings(node, state) : false;
    if (!isSchemaNode(target)) return node;

    state.openRefs.push(ref);
    const result = resolveRefs(target, state, isAllOfPart);
    state.openRefs.pop();
    state.scopedResults.delete(ref);
    // read before the siblings: a sibling can open this ref again and take the entry
    const cycleTargetDepth = state.dependsOnCycleTarget.get(ref);
    state.dependsOnCycleTarget.delete(ref);
    const siblings = resolveRefSiblings(node, state);

    if (isSchemaNode(result)) {
      rememberResult(state, ref, result, cycleTargetDepth);
      const resolvedNode: SchemaNode = {
        ...applyRefSiblings(result, siblings),
        'x-original-ref': ref,
      };
      if (cycleTargetDepth !== undefined) resolvedNode['x-allof-cycle'] = true;
      return stampParentRefs(resolvedNode, state.doc);
    }
    return result;
  }

  if (state.openNodes.has(node)) return { 'x-circular-ref': true };
  state.openNodes.add(node);
  const resolved = Object.fromEntries(
    Object.entries(node).map(([key, value]) => [
      key,
      resolveRefs(value, state, key === 'allOf' && Array.isArray(value)),
    ]),
  );
  state.openNodes.delete(node);
  return resolved;
}

/**
 * Several different patterns of an `allOf`, at least one with a description, stay apart, each with
 * its first description. The first description of a part without a pattern is the general one.
 */
const mergePattern: MergeResolver = (args, ctx) => {
  const descriptions = new Map<string, PatternPart['description']>();
  const addPart = ({ pattern, description }: PatternPart) =>
    descriptions.set(pattern, descriptions.get(pattern) ?? description);
  let general: SchemaNode['description'];
  const items: SchemaNode[] = ctx.allOfItems;
  for (const { pattern, description } of items) {
    if (isDescribedPatterns(pattern)) {
      general ??= pattern.description;
      pattern.parts.forEach(addPart);
    } else if (typeof pattern === 'string') {
      addPart({ pattern, description });
    } else if (pattern === undefined) {
      general ??= description;
    }
  }
  const parts = Array.from(descriptions, ([pattern, description]) => ({ pattern, description }));
  return parts.length > 1 && parts.some((part) => part.description)
    ? { parts, description: general }
    : joinPatterns(args, ctx);
};

const PATTERN_RULES: MergeRules = { '/pattern': { $: mergePattern } };

const MERGE_RULES = {
  '3.0.x': openApiJsonSchemaMergeRules('3.0.x', PATTERN_RULES),
  '3.1.x': openApiJsonSchemaMergeRules('3.1.x', PATTERN_RULES),
};

function prepareSchemaNode(
  node: SchemaNode,
  document: Document,
  resolvedCache: Map<string, unknown>,
  openRefs: string[] = [],
): SchemaNode {
  const v = 'openapi' in document ? document.openapi : undefined;
  const mergeRulesVersion = typeof v === 'string' && v.startsWith('3.0') ? '3.0.x' : '3.1.x';
  const rawResolved = resolveRefs(node, {
    doc: document,
    openRefs,
    resolvedCache,
    dependsOnCycleTarget: new Map(),
    scopedResults: new Map(),
    openNodes: new Set(),
  });
  // The tree builder renders a `false` node, like a `false` property, as allowing no value.
  if (rawResolved === false) return rawResolved as unknown as SchemaNode;
  const resolved = isSchemaNode(rawResolved) ? stampParentRefs(rawResolved, document) : node;
  return mergeOrUnmerged(resolved, mergeRulesVersion);
}

const SCHEMA_CHILD_KEYS = [
  'not',
  'additionalProperties',
  'unevaluatedProperties',
  'additionalItems',
  'contains',
  'propertyNames',
  'if',
  'then',
  'else',
] as const;

const SCHEMA_ARRAY_KEYS = ['allOf', 'oneOf', 'anyOf', 'prefixItems'] as const;

const SCHEMA_MAP_KEYS = [
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  'dependencies',
  'dependentSchemas',
] as const;

function isConditionalNode(node: SchemaNode): boolean {
  return node.if !== undefined && (node.then !== undefined || node.else !== undefined);
}

function isVariantNode(node: SchemaNode): boolean {
  return node.oneOf !== undefined || node.anyOf !== undefined;
}

function conditionalBranchTitle(branch: unknown, fallback: string): string {
  if (isSchemaNode(branch)) {
    if (typeof branch['x-displayName'] === 'string' && branch['x-displayName']) {
      return branch['x-displayName'];
    }
    if (typeof branch.title === 'string' && branch.title) {
      return branch.title;
    }
  }
  return fallback;
}

function isFalseSchema(value: unknown): value is false {
  return value === false;
}

function conditionalToOneOfNode(node: SchemaNode): SchemaNode {
  const { if: ifSchema, then: thenSchema, else: elseSchema } = node;
  const case1Title = conditionalBranchTitle(ifSchema, 'case 1');
  const case2Title = conditionalBranchTitle(elseSchema, 'case 2');

  let case1: SchemaNode | boolean;
  if (isFalseSchema(thenSchema) || isFalseSchema(ifSchema)) {
    case1 = false;
  } else {
    const layers = [thenSchema, ifSchema].filter(isSchemaNode);
    case1 =
      layers.length > 1
        ? { title: case1Title, allOf: layers }
        : { ...(layers[0] ?? {}), title: case1Title };
  }

  const case2: SchemaNode | boolean = isFalseSchema(elseSchema)
    ? false
    : { ...(isSchemaNode(elseSchema) ? elseSchema : {}), title: case2Title };

  return { oneOf: [case1 as SchemaNode, case2 as SchemaNode] };
}

function splitConditionalFromNode(node: SchemaNode): SchemaNode {
  const { if: _if, then: _then, else: _else, ...rest } = node;
  const condOneOf = conditionalToOneOfNode(node);
  if (Object.keys(rest).length === 0) return condOneOf;
  if (rest.oneOf === undefined && rest.anyOf === undefined && !Array.isArray(rest.allOf)) {
    return { ...rest, ...condOneOf };
  }
  const { allOf: existingAllOf, ...withoutAllOf } = rest;
  if (Array.isArray(existingAllOf)) {
    return Object.keys(withoutAllOf).length === 0
      ? { allOf: [...existingAllOf, condOneOf] }
      : { ...withoutAllOf, allOf: [...existingAllOf, condOneOf] };
  }
  return { allOf: [withoutAllOf, condOneOf] };
}

function countAllOfChainFeatures(
  node: SchemaNode,
  active = new Set<object>(),
): { conditionals: number; variants: number; hasDiscriminator: boolean } {
  if (active.has(node)) return { conditionals: 0, variants: 0, hasDiscriminator: false };
  active.add(node);
  try {
    let conditionals = isConditionalNode(node) ? 1 : 0;
    let variants = isVariantNode(node) ? 1 : 0;
    let hasDiscriminator =
      node.discriminator !== undefined || node['x-discriminator'] !== undefined;
    if (Array.isArray(node.allOf)) {
      for (const part of node.allOf) {
        if (!isSchemaNode(part)) continue;
        const counts = countAllOfChainFeatures(part, active);
        conditionals += counts.conditionals;
        variants += counts.variants;
        hasDiscriminator ||= counts.hasDiscriminator;
      }
    }
    return { conditionals, variants, hasDiscriminator };
  } finally {
    active.delete(node);
  }
}

function expandConditionalsInAllOfChain(
  node: SchemaNode,
  active = new Set<object>(),
  memo = new WeakMap<object, SchemaNode>(),
): SchemaNode {
  const cached = memo.get(node);
  if (cached !== undefined) return cached;
  if (active.has(node)) return node;
  active.add(node);
  try {
    let next: SchemaNode = node;
    if (Array.isArray(node.allOf)) {
      const nextAllOf = node.allOf.map((part) =>
        isSchemaNode(part) ? expandConditionalsInAllOfChain(part, active, memo) : part,
      );
      if (nextAllOf.some((part, index) => part !== node.allOf?.[index])) {
        next = { ...next, allOf: nextAllOf };
      }
    }
    const result = isConditionalNode(next) ? splitConditionalFromNode(next) : next;
    memo.set(node, result);
    return result;
  } finally {
    active.delete(node);
  }
}

function mapSchemaArray(
  list: unknown[],
  active: Set<object>,
  memo: WeakMap<object, SchemaNode>,
): unknown[] | undefined {
  const next = list.map((item) =>
    isSchemaNode(item) ? normalizeAllOfConditionals(item, active, memo) : item,
  );
  return next.some((item, i) => item !== list[i]) ? next : undefined;
}

function mapSchemaRecord(
  record: SchemaNode,
  active: Set<object>,
  memo: WeakMap<object, SchemaNode>,
): Record<string, unknown> | undefined {
  let next: Record<string, unknown> | undefined;
  for (const [key, val] of Object.entries(record)) {
    if (!isSchemaNode(val)) continue;
    const normalized = normalizeAllOfConditionals(val, active, memo);
    if (normalized !== val) {
      next ??= { ...record };
      next[key] = normalized;
    }
  }
  return next;
}

/**
 * Lowers `if`/`then`/`else` branches to `oneOf` pairs before `allof-merge` when an `allOf` chain
 * has multiple conditionals or combines conditionals with `oneOf`/`anyOf`, so earlier branches
 * are not overwritten by the last-wins fallback rule.
 */
function normalizeAllOfConditionals(
  node: SchemaNode,
  active = new Set<object>(),
  memo = new WeakMap<object, SchemaNode>(),
): SchemaNode {
  if (!isSchemaNode(node)) return node;
  const cached = memo.get(node);
  if (cached !== undefined) return cached;
  if (active.has(node)) return node;
  active.add(node);

  try {
    let next: SchemaNode | undefined;
    const ensureCopy = (): SchemaNode => (next ??= { ...node });

    for (const key of SCHEMA_CHILD_KEYS) {
      const child = node[key];
      if (!isSchemaNode(child)) continue;
      const normalizedChild = normalizeAllOfConditionals(child, active, memo);
      if (normalizedChild !== child) ensureCopy()[key] = normalizedChild;
    }

    const items = node.items;
    if (Array.isArray(items)) {
      const normalizedItems = mapSchemaArray(items, active, memo);
      if (normalizedItems) ensureCopy().items = normalizedItems as SchemaNode['items'];
    } else if (isSchemaNode(items)) {
      const normalizedItems = normalizeAllOfConditionals(items, active, memo);
      if (normalizedItems !== items) ensureCopy().items = normalizedItems;
    }

    for (const key of SCHEMA_ARRAY_KEYS) {
      const list = node[key];
      if (!Array.isArray(list)) continue;
      const normalizedList = mapSchemaArray(list, active, memo);
      if (normalizedList) ensureCopy()[key] = normalizedList as SchemaNode[];
    }

    for (const key of SCHEMA_MAP_KEYS) {
      const map = node[key];
      if (!isSchemaNode(map)) continue;
      const nextMap = mapSchemaRecord(map, active, memo);
      if (nextMap) (ensureCopy() as Record<string, unknown>)[key] = nextMap;
    }

    const current = next ?? node;
    let result = current;
    if (Array.isArray(current.allOf)) {
      const { conditionals, variants, hasDiscriminator } = countAllOfChainFeatures(current);
      if (!hasDiscriminator && (conditionals > 1 || (conditionals >= 1 && variants >= 1))) {
        result = expandConditionalsInAllOfChain(current);
      }
    } else if (
      isConditionalNode(current) &&
      isVariantNode(current) &&
      current.discriminator === undefined &&
      current['x-discriminator'] === undefined
    ) {
      result = splitConditionalFromNode(current);
    }

    memo.set(node, result);
    return result;
  } finally {
    active.delete(node);
  }
}

// A schema the merge cannot handle renders unmerged.
function mergeOrUnmerged(
  resolved: SchemaNode,
  mergeRulesVersion: keyof typeof MERGE_RULES,
): SchemaNode {
  try {
    const merged = merge(normalizeAllOfConditionals(resolved), {
      mergeCombinarySibling: true,
      applyAdditionalPropertiesToSiblings: false,
      rules: MERGE_RULES[mergeRulesVersion],
    });
    // An allOf with a `false` part merges to `false`, which renders as allowing no value.
    if (merged === false) return merged as unknown as SchemaNode;
    return isSchemaNode(merged) ? merged : resolved;
  } catch (error) {
    reportError('allOfMerge', error, 'Could not merge allOf; rendering the schema unmerged');
    return resolved;
  }
}

// True when the raw allOf $ref chain from `startRef` leads back to `startRef` (mutual cycle).
function rawAllOfCyclesBack(doc: Document, startRef: string): boolean {
  const stack: string[] = [];
  const seen = new Set<string>();
  const pushParts = (ref: string): void => {
    const target = resolveJsonPointerInDocument(doc, ref);
    if (!isSchemaNode(target) || !Array.isArray(target.allOf)) return;
    for (const part of target.allOf) {
      if (isSchemaNode(part) && typeof part.$ref === 'string') stack.push(part.$ref);
    }
  };
  pushParts(startRef);
  while (stack.length > 0) {
    const ref = stack.pop() as string;
    if (ref === startRef) return true;
    if (seen.has(ref)) continue;
    seen.add(ref);
    pushParts(ref);
  }
  return false;
}

function collectAllOfParentRefs(node: SchemaNode, doc: Document): string[] {
  if (!Array.isArray(node.allOf)) return [];
  const acc: string[] = [];
  const push = (ref: string): void => {
    if (!acc.includes(ref)) acc.push(ref);
  };
  for (const part of node.allOf) {
    if (!isSchemaNode(part)) continue;
    if (Array.isArray(part.allOf)) {
      // a composed part with its own declared discriminator is a host, not an intermediate
      const ref = part['x-original-ref'];
      if (part.discriminator && typeof ref === 'string' && !rawAllOfCyclesBack(doc, ref)) {
        push(ref);
      }
      for (const ancestor of collectAllOfParentRefs(part, doc)) push(ancestor);
      continue;
    }
    const ref = part['x-original-ref'];
    if (typeof ref === 'string') push(ref);
  }
  return acc;
}

/** Records inheritance on every resolved ref, so nested schemas keep it after merge erases `allOf`. */
function stampParentRefs(node: SchemaNode, doc: Document): SchemaNode {
  const parentRefs = collectAllOfParentRefs(node, doc);
  if (parentRefs.length > 0) node['x-parentRefs'] = parentRefs;
  return node;
}

const implicitDiscriminatorChildrenCache = new WeakMap<
  object,
  Record<string, Array<{ ref: string; value: string }>>
>();

export function getImplicitDiscriminatorChildren(
  document: Document,
): Record<string, Array<{ ref: string; value: string }>> {
  const cached = implicitDiscriminatorChildrenCache.get(document);
  if (cached) return cached;

  const schemas = document.components?.schemas;
  const map: Record<string, Array<{ ref: string; value: string }>> = {};
  if (schemas && typeof schemas === 'object') {
    for (const [name, raw] of Object.entries(schemas)) {
      if (!isSchemaNode(raw) || !Array.isArray(raw.allOf)) continue;
      const value =
        typeof raw['x-discriminator-value'] === 'string' ? raw['x-discriminator-value'] : name;
      const childRef = `#/components/schemas/${encodeJsonPointerSegment(name)}`;
      for (const part of raw.allOf) {
        if (isSchemaNode(part) && typeof part.$ref === 'string') {
          (map[part.$ref] ??= []).push({ ref: childRef, value });
        }
      }
    }
  }

  implicitDiscriminatorChildrenCache.set(document, map);
  return map;
}

const recursiveRefsCache = new WeakMap<object, ReadonlySet<string>>();

function collectRefs(node: unknown, acc: Set<string>, visited = new Set<object>()): void {
  if (typeof node !== 'object' || node === null || visited.has(node)) return;
  visited.add(node);
  if (!isSchemaNode(node)) {
    if (Array.isArray(node)) for (const item of node) collectRefs(item, acc, visited);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === '$ref' && typeof value === 'string') acc.add(value);
    else collectRefs(value, acc, visited);
  }
  // `discriminator.mapping` values are refs, but they are not `$ref` keys.
  const discriminator = node.discriminator ?? node['x-discriminator'];
  const mapping = isSchemaNode(discriminator) ? discriminator.mapping : undefined;
  if (isSchemaNode(mapping)) {
    for (const target of Object.values(mapping)) {
      if (typeof target === 'string') acc.add(target);
    }
  }
}

function findCyclicNodes(adjacency: Map<string, string[]>): Set<string> {
  const cyclic = new Set<string>();
  let counter = 0;
  const index = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const sccStack: string[] = [];

  for (const start of adjacency.keys()) {
    if (index.has(start)) continue;
    const work: Array<{ node: string; edge: number }> = [{ node: start, edge: 0 }];
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const { node } = frame;
      if (frame.edge === 0) {
        index.set(node, counter);
        lowlink.set(node, counter);
        counter++;
        sccStack.push(node);
        onStack.add(node);
      }
      const neighbors = adjacency.get(node) ?? [];
      if (frame.edge < neighbors.length) {
        const next = neighbors[frame.edge];
        frame.edge++;
        if (!adjacency.has(next)) continue;
        if (!index.has(next)) work.push({ node: next, edge: 0 });
        else if (onStack.has(next))
          lowlink.set(node, Math.min(lowlink.get(node) ?? 0, index.get(next) ?? 0));
        continue;
      }
      if ((lowlink.get(node) ?? 0) === (index.get(node) ?? 0)) {
        const component: string[] = [];
        let popped = '';
        do {
          popped = sccStack.pop() ?? node;
          onStack.delete(popped);
          component.push(popped);
        } while (popped !== node);
        const selfLoop = (adjacency.get(component[0]) ?? []).includes(component[0]);
        if (component.length > 1 || selfLoop) for (const member of component) cyclic.add(member);
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) {
        lowlink.set(parent.node, Math.min(lowlink.get(parent.node) ?? 0, lowlink.get(node) ?? 0));
      }
    }
  }
  return cyclic;
}

function getRecursiveRefs(document: Document): ReadonlySet<string> {
  const cached = recursiveRefsCache.get(document);
  if (cached) return cached;

  const schemas = document.components?.schemas;
  const adjacency = new Map<string, string[]>();
  if (schemas && typeof schemas === 'object') {
    const refOf = (name: string) => `#/components/schemas/${encodeJsonPointerSegment(name)}`;
    const decode = (ref: string) =>
      ref
        .replace(/^#\/components\/schemas\//, '')
        .replace(/~1/g, '/')
        .replace(/~0/g, '~');
    const isDiscriminatorParent = (ref: string): boolean => {
      const def = schemas[decode(ref)];
      return isSchemaNode(def) && !!(def.discriminator || def['x-discriminator']);
    };

    for (const [name, def] of Object.entries(schemas)) {
      const refs = new Set<string>();
      collectRefs(def, refs);
      adjacency.set(refOf(name), [...refs]);
    }
    // A schema whose `allOf` references a discriminator parent is an implicit
    // variant of that parent — a reverse edge a forward `$ref` scan cannot see.
    for (const [name, def] of Object.entries(schemas)) {
      if (!isSchemaNode(def) || !Array.isArray(def.allOf)) continue;
      for (const part of def.allOf) {
        if (
          isSchemaNode(part) &&
          typeof part.$ref === 'string' &&
          isDiscriminatorParent(part.$ref)
        ) {
          adjacency.get(part.$ref)?.push(refOf(name));
        }
      }
    }
  }

  const result = findCyclicNodes(adjacency);
  recursiveRefsCache.set(document, result);
  return result;
}

export const JsonSchemaDialectId = schemaKind.JSON_SCHEMA;

export const jsonSchemaDialect: SchemaProcessorDialect = {
  id: JsonSchemaDialectId,
  process(schema, document, options?: SchemaProcessorOptions): PropertyType {
    const resolvedCache = new Map<string, unknown>();
    const rootJsonPointer = options?.rootJsonPointer ?? '#';
    const openRefs =
      rootJsonPointer.startsWith('#/') && schema.$ref !== rootJsonPointer ? [rootJsonPointer] : [];
    const merged = prepareSchemaNode(schema, document, resolvedCache, openRefs);
    const ctx: SchemaTreeContext = {
      prepareVariant: (node) => prepareSchemaNode(node, document, resolvedCache),
      prepareRefOnItsOwn: (ref) => {
        const target = resolveJsonPointerInDocument(document, ref);
        return isSchemaNode(target)
          ? prepareSchemaNode(target, document, resolvedCache, [ref])
          : undefined;
      },
      definitionOf: (ref) => resolveJsonPointerInDocument(document, ref),
      propertyRefCache: new Map(),
      variantResolutionCache: new Map(),
      propertyTargetCache: new Map(),
      implicitDiscriminatorChildren: getImplicitDiscriminatorChildren(document),
      exampleSerializer: options?.exampleSerializer,
      sortRequiredPropsFirst: options?.sortRequiredPropsFirst,
      activeRefs: rootJsonPointer.startsWith('#/') ? new Set([rootJsonPointer]) : new Set(),
      depth: 0,
      recursiveRefs: getRecursiveRefs(document),
      protobuf: options?.protobuf,
    };
    return buildPropertyTree(merged, ctx, rootJsonPointer);
  },
};
