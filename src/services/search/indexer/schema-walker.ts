import { hasRbacScope } from '../../../adapters/rbac.js';

import type { OperationParameter } from '@redocly/theme/core/types';
import type { SchemaEntry } from '../../../types/store.js';
import type { DeepLinkBuilder } from '../../../utils/deep-link.js';
import type { DiscriminatorObject, SchemaNode } from '../../../types/schema.js';
import type { DescriptionFormatter, WalkScope } from './context.js';
import type { AccessFilter } from '../../../utils/access-filter.js';

import { schemaKind } from '../../../types/common.js';
import { appendArraySuffix, appendVariantSuffix } from '../../../utils/deep-link.js';
import { buildAsyncMessageDeepLink, buildFieldDeepLink } from './deep-links.js';
import { truncateIndexedExample } from './param.js';
import { asyncSubsectionOf, responseCodeOf } from './places.js';

/** How deep a schema use walks: each field, array item and variant level counts one. */
const MAX_SCHEMA_DEPTH = 10;
/** A subtype indexes its siblings' fields only up to this many discriminator options. */
const MAX_INDEXED_SIBLING_SUBTYPES = 16;

/**
 * The fields of one schema at one property level, without the parts that depend on where the
 * schema is used. One indexer builds each group once; every use of the schema shares it.
 */
export type SchemaFieldGroup = {
  rows: SchemaFieldRow[];
  /** The `$ref`s the group's walk entered inline, by entry; see {@link SchemaFieldRow}. */
  entries: string[];
};

/**
 * A field of a group. `link` is its anchor path relative to the field above it: the anchor path
 * of the field is the anchor path above it followed by `link`. `depth` is the walk depth of the
 * field inside the group. `child` is the group of the field's own fields. A use leaves out a
 * field whose `ref` it already walked, a field under an entry of `via` whose `$ref` it walked
 * before it reached the entry, and the fields under a field whose every `gate` it already walked.
 * `same` is the index of an earlier row with the same name, description and values, from
 * another variant: a use shows the first of them it reaches.
 */
export type SchemaFieldRow = Pick<
  OperationParameter,
  'description' | 'type' | 'required' | 'example' | 'enum'
> & {
  name: string;
  link: string;
  depth: number;
  child?: number;
  ref?: string;
  via?: number[];
  gate?: string[];
  same?: number;
};

/**
 * Where a document uses a schema: the group of the schema's top-level fields, the place and
 * media type its rows show, and the deep link of a field from its anchor path. `at` is the
 * number of the document's own rows that come before the schema's rows.
 */
export type SchemaFieldUse = {
  group: number;
  place: string;
  mediaType: string | undefined;
  deepLink: (fieldPath: string) => string;
  scope: WalkScope;
  at: number;
};

type SchemaWalkFrame = {
  linkPath: string[];
  depth: number;
  inDiscriminatorVariant?: boolean;
  discriminatorPropertyName?: string;
  discriminatorLinkPath?: string[];
  discriminatorValues?: string[];
  outerDiscriminators?: { propertyName: string; linkPath: string[] }[];
  inheritingSchema?: SchemaNode;
  /** The entries the walk is under. */
  via?: number[];
  /** The entry of the `allOf` part each merged property came from. */
  propertyEntries?: Record<string, number>;
};

type SchemaWalkFn = (next: SchemaNode, nextFrame: SchemaWalkFrame) => void;

type GroupFilter = { accessFilter: AccessFilter; pathOnly: boolean };

type GroupWalkContext = GroupFilter & {
  rows: SchemaFieldRow[];
  /** The index of the first row with each id. */
  rowIds: Map<string, number>;
  visited: Set<string>;
  entries: string[];
};

export type SchemaFieldsArgs = {
  schemaId: string;
  place: string;
  link: DeepLinkBuilder;
  mediaType?: string;
  hasMultipleMediaTypes?: boolean;
  isResponse?: boolean;
  /** Defaults to the regular direction: a response hides writeOnly, a request hides readOnly. */
  accessFilter?: AccessFilter;
  linkType?: string;
};

/**
 * Walks raw JSON schemas from the schema store into shared field groups: each schema's fields
 * at one property level are walked once, and a use of the schema refers to its group.
 */
export class SchemaWalker {
  #schemaStore: Record<string, SchemaEntry> | undefined;
  #document: Record<string, unknown> | undefined;
  #formatDescription: DescriptionFormatter;
  #groups: SchemaFieldGroup[] = [];
  #groupIds = new Map<string, number>();
  #pending: {
    id: number;
    schema: SchemaNode;
    inheritingSchema?: SchemaNode;
    root: boolean;
    filter: GroupFilter;
  }[] = [];
  #nodeIds = new WeakMap<object, number>();
  #nextNodeId = 0;

  constructor(deps: {
    schemaStore?: Record<string, SchemaEntry>;
    document?: Record<string, unknown>;
    formatDescription: DescriptionFormatter;
  }) {
    this.#schemaStore = deps.schemaStore;
    this.#document = deps.document;
    this.#formatDescription = deps.formatDescription;
  }

  /** Every group built so far, by id; a group is complete once the call that created it returned. */
  get groups(): readonly SchemaFieldGroup[] {
    return this.#groups;
  }

  extractSchemaFields(
    { schemaId, ...args }: SchemaFieldsArgs,
    scope: WalkScope = {},
  ): Omit<SchemaFieldUse, 'at'> | undefined {
    const entry = this.#schemaStore?.[schemaId];
    if (!entry || entry.kind !== schemaKind.JSON_SCHEMA) return undefined;
    if (hasRbacScope(entry)) return undefined;
    return this.extractSchemaNodeFields(entry.data, args, scope);
  }

  /** Walks a schema that is not in the store (MCP input/output schemas, prompt arguments). */
  extractSchemaNodeFields(
    schema: SchemaNode,
    {
      place,
      link,
      mediaType,
      hasMultipleMediaTypes = false,
      isResponse = false,
      accessFilter = { skipReadOnly: !isResponse, skipWriteOnly: isResponse },
      linkType,
    }: Omit<SchemaFieldsArgs, 'schemaId'>,
    scope: WalkScope = {},
  ): Omit<SchemaFieldUse, 'at'> {
    const group = this.#groupOf(schema, undefined, true, {
      accessFilter,
      pathOnly: !!scope.pathOnly,
    });
    this.#buildPending();
    const asyncSubsection = asyncSubsectionOf(place);
    const contentType = hasMultipleMediaTypes ? mediaType : undefined;
    const type = linkType ?? (isResponse ? 'response' : 'request');
    const responseCode = responseCodeOf(place);
    const deepLink = (fieldPath: string): string =>
      asyncSubsection
        ? buildAsyncMessageDeepLink(link, scope.messageKey, asyncSubsection, [fieldPath])
        : buildFieldDeepLink({
            link,
            type,
            contentType,
            responseCode,
            fieldPath: [fieldPath],
            scope,
          });
    return { group, place, mediaType, deepLink, scope };
  }

  resolveParameterType(schemaId: string): string {
    const entry = this.#schemaStore?.[schemaId];
    if (!entry || entry.kind !== schemaKind.JSON_SCHEMA) return 'unknown';
    const schema = entry.data as SchemaNode;
    const effective = this.resolveEffectiveSchema(schema);
    return this.#detectType(effective);
  }

  resolveEffectiveSchema(schema: SchemaNode): SchemaNode {
    if (schema.allOf) {
      const merged = this.#mergeAllOf(schema.allOf);
      if (schema.description) merged.description = schema.description;
      return merged;
    }
    if (schema.$ref) {
      const resolved = this.#resolveRef(schema.$ref);
      if (resolved) {
        const merged = { ...resolved };
        if (schema.description) merged.description = schema.description;
        return merged;
      }
    }
    return schema;
  }

  /**
   * The group of `schema` under `filter`. A root group's anchor paths start empty; a child
   * group's start with the separator that follows the field above it. An array of a schema
   * shares one group with every other array of that schema.
   */
  #groupOf(
    schema: SchemaNode,
    inheritingSchema: SchemaNode | undefined,
    root: boolean,
    filter: GroupFilter,
  ): number {
    const { accessFilter, pathOnly } = filter;
    const key = [
      this.#shapeKey(schema),
      inheritingSchema ? this.#nodeId(inheritingSchema) : '',
      root ? 'r' : 'c',
      Number(accessFilter.skipReadOnly),
      Number(accessFilter.skipWriteOnly),
      Number(pathOnly),
    ].join(':');
    let id = this.#groupIds.get(key);
    if (id === undefined) {
      id = this.#groups.length;
      this.#groups.push({ rows: [], entries: [] });
      this.#groupIds.set(key, id);
      this.#pending.push({ id, schema, inheritingSchema, root, filter });
    }
    return id;
  }

  #buildPending(): void {
    for (let next = this.#pending.pop(); next; next = this.#pending.pop()) {
      const ctx: GroupWalkContext = {
        ...next.filter,
        rows: [],
        rowIds: new Map(),
        visited: new Set(),
        entries: [],
      };
      this.#walkSchemaNode(
        next.root ? next.schema : this.resolveEffectiveSchema(next.schema),
        { linkPath: next.root ? [] : [''], depth: 0, inheritingSchema: next.inheritingSchema },
        ctx,
      );
      this.#groups[next.id] = { rows: ctx.rows, entries: ctx.entries };
    }
  }

  /** The walk of a plain array is the walk of its items, so arrays of one schema share a key. */
  #shapeKey(schema: SchemaNode): string {
    let node = schema;
    let prefix = '';
    const unwrapped = new Set<SchemaNode>();
    while (this.#isPlainArray(node) && !unwrapped.has(node)) {
      unwrapped.add(node);
      const { items } = node;
      prefix += '[]';
      node = (items.$ref && this.#resolveRef(items.$ref)) || items;
    }
    return prefix + this.#nodeId(node);
  }

  #isPlainArray(schema: SchemaNode): schema is SchemaNode & { items: SchemaNode } {
    const { items } = schema;
    return (
      !!items &&
      typeof items === 'object' &&
      !Array.isArray(items) &&
      !schema.$ref &&
      !schema.allOf &&
      !schema.oneOf &&
      !schema.anyOf &&
      !schema.properties &&
      !schema.if &&
      !(schema.discriminator ?? schema['x-discriminator']) &&
      !hasRbacScope(schema)
    );
  }

  #nodeId(node: object): number {
    let id = this.#nodeIds.get(node);
    if (id === undefined) {
      id = this.#nextNodeId++;
      this.#nodeIds.set(node, id);
    }
    return id;
  }

  #detectType(schema: SchemaNode): string {
    if (Array.isArray(schema.type)) return schema.type.join(' | ');
    if (schema.type) return schema.type;
    if (schema.properties || schema.additionalProperties) return 'object';
    if (schema.items) return 'array';
    if (schema.enum) return 'string';
    return 'any';
  }

  #inheritingSchemaOf(schema: SchemaNode): SchemaNode | undefined {
    return schema.allOf && this.#inheritsDiscriminator(schema.allOf) ? schema : undefined;
  }

  #inheritsDiscriminator(allOf: SchemaNode[], seen = new Set<string>()): boolean {
    return allOf.some((part) => {
      if (!part.$ref) return !!part.allOf && this.#inheritsDiscriminator(part.allOf, seen);
      if (seen.has(part.$ref)) return false;
      seen.add(part.$ref);
      const parent = this.#resolveRef(part.$ref);
      if ((parent?.discriminator ?? parent?.['x-discriminator'])?.propertyName) return true;
      return !!parent?.allOf && this.#inheritsDiscriminator(parent.allOf, seen);
    });
  }

  #resolveRef(ref: string): SchemaNode | undefined {
    if (!ref.startsWith('#/')) return undefined;
    const segments = ref.slice(2).split('/');
    let current: unknown = this.#document;
    for (const segment of segments) {
      if (current == null || typeof current !== 'object') return undefined;
      current = (current as Record<string, unknown>)[segment];
    }
    return current != null && typeof current === 'object' ? (current as SchemaNode) : undefined;
  }

  #walkSchemaNode(
    schema: SchemaNode,
    { inheritingSchema, ...frame }: SchemaWalkFrame,
    ctx: GroupWalkContext,
  ): void {
    if (frame.depth > MAX_SCHEMA_DEPTH || hasRbacScope(schema)) return;

    const walk = (next: SchemaNode, nextFrame: SchemaWalkFrame): void =>
      this.#walkSchemaNode(next, nextFrame, ctx);

    if (schema.$ref) {
      this.#walkRefTarget(schema.$ref, walk, frame, ctx);
      return;
    }

    if (schema.allOf) {
      const propertyEntries: Record<string, number> = {};
      walk(this.#mergeAllOf(schema.allOf, { ctx, propertyEntries }), {
        ...frame,
        inheritingSchema: this.#inheritingSchemaOf(schema),
        propertyEntries,
      });
      return;
    }

    const declaresVariants = Array.isArray(schema.oneOf ?? schema.anyOf);
    const nestedHost = !inheritingSchema && declaresVariants;
    const discriminator = schema.discriminator ?? schema['x-discriminator'];
    if (discriminator?.propertyName && (!frame.inDiscriminatorVariant || nestedHost)) {
      const subtype = declaresVariants ? undefined : inheritingSchema;
      this.#walkDiscriminatorVariants(schema, discriminator, walk, frame, subtype);
      return;
    }

    const variants = schema.oneOf ?? schema.anyOf;
    if (variants) {
      this.#walkVariants(schema, variants, walk, frame, ctx);
      return;
    }

    if (schema.if && (schema.then || schema.else)) {
      this.#walkConditional(schema, walk, frame);
      return;
    }

    if (schema.properties) {
      this.#walkProperties(schema, frame, ctx);
    }

    this.#walkItems(schema, walk, frame, ctx);
  }

  /** Enters `ref` once per group walk; undefined when the walk entered it already. */
  #enter(ref: string, ctx: GroupWalkContext): number | undefined {
    if (ctx.visited.has(ref)) return undefined;
    ctx.visited.add(ref);
    return ctx.entries.push(ref) - 1;
  }

  /** The frame for a schema entered through entry `entry` (when given). */
  #under(frame: SchemaWalkFrame, entry: number | undefined): SchemaWalkFrame {
    const { propertyEntries: _, ...rest } = frame;
    return entry === undefined ? rest : { ...rest, via: [...(frame.via ?? []), entry] };
  }

  #walkRefTarget(
    ref: string,
    walk: SchemaWalkFn,
    frame: SchemaWalkFrame,
    ctx: GroupWalkContext,
  ): void {
    const entry = this.#enter(ref, ctx);
    if (entry === undefined) return;
    const resolved = this.#resolveRef(ref);
    if (resolved) {
      walk(resolved, this.#under(frame, entry));
    }
  }

  /**
   * Spread-merges `allOf` parts. With `walk`, a `$ref` part the group walk entered already is
   * skipped, and `propertyEntries` gets the entry of the part each property came from.
   */
  #mergeAllOf(
    subschemas: SchemaNode[],
    walk?: { ctx: GroupWalkContext; propertyEntries: Record<string, number> },
  ): SchemaNode {
    const merged: SchemaNode = {};
    for (const sub of subschemas) {
      let resolved: SchemaNode | undefined = sub;
      let entry: number | undefined;
      if (sub.$ref) {
        if (walk) {
          entry = this.#enter(sub.$ref, walk.ctx);
          if (entry === undefined) continue;
        }
        resolved = this.#resolveRef(sub.$ref);
      }
      if (!resolved) continue;
      if (walk) {
        for (const name of Object.keys(resolved.properties ?? {})) {
          if (entry === undefined) delete walk.propertyEntries[name];
          else walk.propertyEntries[name] = entry;
        }
      }
      const prevProperties = merged.properties;
      const prevRequired = merged.required;
      Object.assign(merged, resolved);
      if (prevProperties || resolved.properties) {
        merged.properties = { ...(prevProperties || {}), ...(resolved.properties || {}) };
      }
      if (prevRequired || resolved.required) {
        merged.required = [...(prevRequired || []), ...(resolved.required || [])];
      }
    }
    delete merged.allOf;
    return merged;
  }

  #walkVariants(
    schema: SchemaNode,
    variants: SchemaNode[],
    walk: SchemaWalkFn,
    frame: SchemaWalkFrame,
    ctx: GroupWalkContext,
  ): void {
    if (schema.properties) {
      walk(
        { ...schema, oneOf: undefined, anyOf: undefined },
        {
          ...frame,
          linkPath: appendVariantSuffix(frame.linkPath, '&oneof=0'),
        },
      );
    }
    variants.forEach((variant, index) => {
      const entry = variant.$ref ? this.#enter(variant.$ref, ctx) : undefined;
      if (variant.$ref && entry === undefined) return;
      const resolved = variant.$ref ? this.#resolveRef(variant.$ref) : variant;
      if (resolved) {
        walk(resolved, {
          ...this.#under(frame, entry),
          linkPath: appendVariantSuffix(frame.linkPath, `&oneof=${index}`),
          depth: frame.depth + 1,
        });
      }
    });
  }

  #walkConditional(schema: SchemaNode, walk: SchemaWalkFn, frame: SchemaWalkFrame): void {
    const { if: ifSchema, then: thenSchema, else: elseSchema, ...base } = schema;
    const branches: SchemaNode[] = [
      { allOf: [base, thenSchema ?? {}, ifSchema ?? {}] },
      { allOf: [base, elseSchema ?? {}] },
    ];
    branches.forEach((branch, index) => {
      walk(branch, {
        ...this.#under(frame, undefined),
        linkPath: appendVariantSuffix(frame.linkPath, `&oneof=${index}`),
        depth: frame.depth + 1,
      });
    });
  }

  #walkProperties(schema: SchemaNode, frame: SchemaWalkFrame, ctx: GroupWalkContext): void {
    const requiredList = schema.required || [];

    for (const [name, prop] of Object.entries(schema.properties ?? {})) {
      if (hasRbacScope(prop)) continue;
      const storeTarget = this.#storeRefTarget(prop);
      const resolved = storeTarget
        ? { ...storeTarget, ...prop, $ref: undefined }
        : this.#resolvePropertySchema(prop);
      if (!resolved) continue;

      const effective = this.resolveEffectiveSchema(resolved);
      if (!this.#isIndexableProperty(resolved, effective, ctx)) continue;
      const isFreeFormMap = resolved.additionalProperties !== undefined && !resolved.properties;

      const isDiscriminatorRow = name === frame.discriminatorPropertyName;
      const row = this.#buildRow(name, resolved, effective, requiredList, frame);
      const partEntry = frame.propertyEntries?.[name];
      const via = partEntry === undefined ? frame.via : [...(frame.via ?? []), partEntry];
      if (via?.length) row.via = via;

      // Every variant's discriminator row shares one anchor, so those merge their values
      // into one row (id without the values); other fields keep one row per value set.
      const rowId = [
        name,
        row.description,
        isDiscriminatorRow ? '' : (row.enum?.join(',') ?? ''),
      ].join('\u0000');
      const first = ctx.rowIds.get(rowId);
      if (first !== undefined) {
        // A use may reach only a later copy, so every copy of a discriminator row lists all values.
        if (isDiscriminatorRow && row.enum) {
          const values = [...new Set([...(ctx.rows[first].enum ?? []), ...row.enum])];
          for (const copy of ctx.rows) {
            if (copy === ctx.rows[first] || copy.same === first) copy.enum = values;
          }
          row.enum = values;
        } else if (isDiscriminatorRow) {
          row.enum = ctx.rows[first].enum;
        }
        row.same = first;
      } else {
        ctx.rowIds.set(rowId, ctx.rows.length);
      }
      ctx.rows.push(row);

      if (prop.$ref && !storeTarget) row.ref = prop.$ref;
      if (!storeTarget && !isDiscriminatorRow && !isFreeFormMap && this.#mayHaveFields(effective)) {
        row.child = this.#groupOf(resolved, this.#inheritingSchemaOf(resolved), false, ctx);
        const gate = this.#gateOf(resolved);
        if (gate.length) row.gate = gate;
      }
    }
  }

  /** Schemas whose walk yields no field: a property typed by one has no group. */
  #mayHaveFields(schema: SchemaNode): boolean {
    return !!(
      schema.properties ||
      schema.allOf ||
      schema.oneOf ||
      schema.anyOf ||
      schema.$ref ||
      schema.if ||
      (schema.items && typeof schema.items === 'object' && !Array.isArray(schema.items))
    );
  }

  /**
   * The `$ref`s that, once walked, leave nothing new below a field: the parts of an `allOf` made
   * of references only. Its group merges them without entries, so a use walks them with the field.
   */
  #gateOf(resolved: SchemaNode): string[] {
    const refs = (resolved.allOf ?? []).map((part) => part.$ref);
    return refs.length && refs.every((ref): ref is string => ref !== undefined) ? refs : [];
  }

  #storeRefTarget(prop: SchemaNode): SchemaNode | undefined {
    if (this.#document || !prop.$ref?.startsWith('#/')) return undefined;
    const entry = this.#schemaStore?.[prop.$ref.slice(2)];
    if (!entry || entry.kind !== schemaKind.JSON_SCHEMA || hasRbacScope(entry)) return undefined;
    return entry.data;
  }

  /** Resolves a property `$ref`; returns undefined for an unresolvable ref. */
  #resolvePropertySchema(prop: SchemaNode): SchemaNode | undefined {
    return prop.$ref ? this.#resolveRef(prop.$ref) : prop;
  }

  #isIndexableProperty(resolved: SchemaNode, effective: SchemaNode, filter: GroupFilter): boolean {
    if (hasRbacScope(resolved) || hasRbacScope(effective)) return false;
    // Schema pages render both readOnly and writeOnly fields.
    const respectsDirection = !filter.pathOnly;
    if (respectsDirection && effective.readOnly && filter.accessFilter.skipReadOnly) return false;
    if (respectsDirection && effective.writeOnly && filter.accessFilter.skipWriteOnly) return false;
    return true;
  }

  #resolveFieldLinkPath(
    name: string,
    isDiscriminatorRow: boolean,
    frame: SchemaWalkFrame,
  ): string[] {
    const outer = frame.outerDiscriminators?.find((row) => row.propertyName === name);
    const parentLinkPath = outer
      ? outer.linkPath
      : isDiscriminatorRow && frame.discriminatorLinkPath
        ? frame.discriminatorLinkPath
        : frame.linkPath;
    return [...parentLinkPath, name];
  }

  #buildRow(
    name: string,
    resolved: SchemaNode,
    effective: SchemaNode,
    requiredList: string[],
    frame: SchemaWalkFrame,
  ): SchemaFieldRow {
    const rawDesc = resolved.description ?? effective.description;
    const rawExample = resolved.example ?? effective.example;
    const isDiscriminatorRow = name === frame.discriminatorPropertyName;
    return {
      name,
      description: rawDesc ? this.#formatDescription(rawDesc) : '',
      type: this.#detectType(effective),
      required: requiredList.includes(name),
      example:
        rawExample !== undefined
          ? truncateIndexedExample(
              typeof rawExample === 'string' ? rawExample : JSON.stringify(rawExample),
            )
          : undefined,
      enum: this.#resolveIndexedValues(name, resolved, effective, frame),
      link: this.#resolveFieldLinkPath(name, isDiscriminatorRow, frame).join('/'),
      depth: frame.depth,
    };
  }

  #resolveIndexedValues(
    name: string,
    resolved: SchemaNode,
    effective: SchemaNode,
    frame: SchemaWalkFrame,
  ): string[] | undefined {
    if (Array.isArray(effective.enum) && effective.enum.length) {
      return effective.enum.map(String);
    }
    const constValue = resolved.const ?? effective.const;
    if (constValue !== undefined) return [String(constValue)];
    if (name === frame.discriminatorPropertyName && frame.discriminatorValues?.length) {
      return frame.discriminatorValues;
    }
    return undefined;
  }

  #walkItems(
    schema: SchemaNode,
    walk: SchemaWalkFn,
    frame: SchemaWalkFrame,
    ctx: GroupWalkContext,
  ): void {
    if (!schema.items || typeof schema.items !== 'object' || Array.isArray(schema.items)) return;
    const entry = schema.items.$ref ? this.#enter(schema.items.$ref, ctx) : undefined;
    if (schema.items.$ref && entry === undefined) return;
    const resolved = schema.items.$ref ? this.#resolveRef(schema.items.$ref) : schema.items;
    if (resolved) {
      walk(resolved, {
        ...this.#under(frame, entry),
        linkPath: appendArraySuffix(frame.linkPath),
        depth: frame.depth + 1,
      });
    }
  }

  #walkDiscriminatorVariants(
    schema: SchemaNode,
    discriminator: DiscriminatorObject,
    walk: SchemaWalkFn,
    frame: SchemaWalkFrame,
    subtype: SchemaNode | undefined,
  ): void {
    const options = this.#resolveDiscriminatorOptions(schema, discriminator);
    const outer = frame.discriminatorPropertyName
      ? {
          propertyName: frame.discriminatorPropertyName,
          linkPath: frame.discriminatorLinkPath ?? frame.linkPath,
        }
      : undefined;
    const variantFrame = (index: number, values: string[] | undefined): SchemaWalkFrame => ({
      ...frame,
      outerDiscriminators: outer
        ? [...(frame.outerDiscriminators ?? []), outer]
        : frame.outerDiscriminators,
      linkPath: appendVariantSuffix(frame.linkPath, `&d=${index}`),
      inDiscriminatorVariant: true,
      discriminatorPropertyName: discriminator.propertyName,
      discriminatorLinkPath: frame.linkPath,
      discriminatorValues: values,
    });

    if (schema.properties) {
      const allValues = options.flatMap((option) =>
        option.value !== undefined ? [option.value] : [],
      );
      const subtypeIndex = Math.max(
        0,
        options.findIndex((option) => option.schema === subtype),
      );
      walk(
        {
          ...schema,
          discriminator: undefined,
          'x-discriminator': undefined,
          oneOf: undefined,
          anyOf: undefined,
        },

        options.length
          ? {
              ...variantFrame(subtypeIndex, allValues.length ? allValues : undefined),
              ...(frame.inDiscriminatorVariant && { linkPath: frame.linkPath }),
            }
          : frame,
      );
    }
    if (subtype && options.length > MAX_INDEXED_SIBLING_SUBTYPES) return;

    options.forEach((option, index) => {
      walk(option.schema, {
        ...this.#under(
          variantFrame(index, option.value !== undefined ? [option.value] : undefined),
          undefined,
        ),
        depth: frame.depth + 1,
      });
    });
  }

  #resolveDiscriminatorOptions(
    schema: SchemaNode,
    discriminator: DiscriminatorObject,
  ): { schema: SchemaNode; value?: string }[] {
    const variants = schema.oneOf ?? schema.anyOf ?? [];
    const mapping = Object.entries(discriminator.mapping ?? {});
    if (mapping.length === 0) return variants.map((variant) => ({ schema: variant }));

    const resolveMapped = (ref: string): SchemaNode =>
      variants.find((variant) => variant.$ref === ref || variant['x-original-ref'] === ref) ??
      this.#resolveRef(ref) ??
      {};

    const options: { schema: SchemaNode; value?: string }[] = mapping
      .filter(([, ref]) => ref !== discriminator.defaultMapping)
      .map(([value, ref]) => ({ schema: resolveMapped(ref), value }));
    if (discriminator.defaultMapping) {
      const defaultEntry = mapping.find(([, ref]) => ref === discriminator.defaultMapping);
      options.push({
        schema: resolveMapped(discriminator.defaultMapping),
        value: defaultEntry?.[0],
      });
    }
    return options;
  }
}

/**
 * Visits the rows a use reaches, depth first in walk order: a field, then the fields under it,
 * down to the walk depth `MAX_SCHEMA_DEPTH`. `path` holds the names of the fields above the row;
 * `linkPath` is the row's anchor path. `enter` (when given) skips the fields under a field
 * whose group it rejects.
 */
export function forEachSchemaRow(
  groups: readonly SchemaFieldGroup[],
  use: Pick<SchemaFieldUse, 'group'>,
  visit: (row: SchemaFieldRow, path: string[], linkPath: string) => void,
  enter?: (group: number) => boolean,
): void {
  const walked = new Set<string>();
  const walk = (group: number, path: string[], base: string, baseDepth: number): void => {
    const { rows, entries } = groups[group];
    const entered = new Map<number, boolean>();
    const reachable = (row: SchemaFieldRow): boolean =>
      (row.via ?? []).every((entry) => {
        let open = entered.get(entry);
        if (open === undefined) {
          open = !walked.has(entries[entry]);
          entered.set(entry, open);
          walked.add(entries[entry]);
        }
        return open;
      });
    const shown = new Set<number>();
    for (const [index, row] of rows.entries()) {
      const depth = baseDepth + row.depth;
      if (depth > MAX_SCHEMA_DEPTH || !reachable(row) || shown.has(row.same ?? index)) continue;
      if (row.ref !== undefined) {
        if (walked.has(row.ref)) continue;
        walked.add(row.ref);
      }
      shown.add(row.same ?? index);
      const linkPath = base + row.link;
      visit(row, path, linkPath);
      if (row.child === undefined || depth + 1 > MAX_SCHEMA_DEPTH) continue;
      if (enter && !enter(row.child)) continue;
      if (row.gate?.every((ref) => walked.has(ref))) continue;
      for (const ref of row.gate ?? []) walked.add(ref);
      walk(row.child, [...path, row.name], linkPath, depth + 1);
    }
  };
  walk(use.group, [], '', 0);
}

/** The row of a document for one field a use reaches. */
export function schemaRowParameter(
  row: SchemaFieldRow,
  use: SchemaFieldUse,
  path: string[],
  linkPath: string,
): OperationParameter {
  return {
    name: row.name,
    description: row.description,
    place: use.place,
    mediaType: use.mediaType,
    path,
    type: row.type,
    required: row.required,
    deepLink: use.deepLink(linkPath),
    example: row.example,
    enum: row.enum,
  };
}
