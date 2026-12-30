import type { Node } from '@redocly/markdoc';
import type { AsyncApiDefinition } from './asyncapi';
import type { ObjectValues } from './common';
import type { OpenAPIDefinition } from './openapi';

export type DiscriminatorObject = {
  propertyName?: string;
  mapping?: Record<string, string>;
  defaultMapping?: string;
  'x-explicitMappingOnly'?: boolean;
};

export function isLimitedToMapping(discriminator: DiscriminatorObject): boolean {
  return (
    discriminator['x-explicitMappingOnly'] ?? Object.keys(discriminator.mapping ?? {}).length > 0
  );
}

/** One of several patterns that an `allOf` combines, with the description of its own part. */
export type PatternPart = { pattern: string; description?: string | Node | Node[] };

/** The patterns that an `allOf` combines, and the description of the parts that have no pattern. */
export type DescribedPatterns = { parts: PatternPart[]; description?: string | Node | Node[] };

export type SchemaNode = {
  type?: string | string[];
  format?: string;
  title?: string;
  description?: string | Node | Node[];
  /** `DescribedPatterns` only after the `allOf` merge, when it combines described patterns. */
  pattern?: string | DescribedPatterns;
  default?: unknown;
  example?: unknown;
  const?: unknown;
  enum?: string[];
  deprecated?: boolean;
  nullable?: boolean;
  readOnly?: boolean;
  writeOnly?: boolean;

  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number | boolean;
  exclusiveMaximum?: number | boolean;
  multipleOf?: number;

  minLength?: number;
  maxLength?: number;
  contentEncoding?: string;
  contentMediaType?: string;

  properties?: Record<string, SchemaNode>;
  additionalProperties?: SchemaNode | boolean;
  unevaluatedProperties?: SchemaNode | boolean;
  patternProperties?: Record<string, SchemaNode>;
  required?: string[];
  minProperties?: number;
  maxProperties?: number;

  items?: SchemaNode | SchemaNode[] | boolean;
  prefixItems?: SchemaNode[];
  additionalItems?: SchemaNode | boolean;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;

  oneOf?: SchemaNode[];
  anyOf?: SchemaNode[];
  allOf?: SchemaNode[];
  if?: SchemaNode;
  then?: SchemaNode;
  else?: SchemaNode;
  discriminator?: DiscriminatorObject;

  $ref?: string;

  externalDocs?: { url?: string; description?: string };

  // the ref of the open ancestor a cycle stub stands for, or true when that ref is unknown
  'x-circular-ref'?: boolean | string;
  'x-allof-cycle'?: boolean;
  'x-complex'?: boolean;
  'x-nullable'?: boolean;
  'x-original-ref'?: string;
  'x-badges'?: BadgeType[];
  'x-enumDescriptions'?: Record<string, string | Node | Node[]>;
  'x-additionalPropertiesName'?: string;
  'x-discriminator'?: DiscriminatorObject;
  'x-displayName'?: string;
  'x-parentRefs'?: string[];
  'x-refsStack'?: string[];

  [key: string]: unknown;
};

export type AccessMode = 'read-only' | 'write-only' | undefined;

export type Document = OpenAPIDefinition | AsyncApiDefinition;

export function isSchemaNode(value: unknown): value is SchemaNode {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isDescribedPatterns(value: unknown): value is DescribedPatterns {
  return isSchemaNode(value) && Array.isArray(value.parts);
}

export function isStructuredExample(example: unknown): example is object {
  return typeof example === 'object' && example !== null;
}

export type PropertyType = {
  type: string;
  title?: string;
  schemaName?: string;
  /** Shown on the row instead of the property key, which stays the stable part of deep links. */
  displayName?: string;
  isAdditionalProperty?: boolean;
  isAdditionalItems?: boolean;
  isTupleItem?: boolean;
  isPatternProperty?: boolean;
  isCircular?: boolean;
  isComplex?: boolean;
  isExpandable?: boolean;
  isRequired?: boolean;
  isDeprecated?: boolean;
  description?: string | Node | Node[];
  pattern?: string;
  /** Set instead of `pattern` when `allOf` combines several patterns and at least one is described. */
  patterns?: PatternPart[];
  example?: string | object;
  /** The values of the schema's `examples` list after the first, which is `example`. */
  otherExamples?: (string | object)[];
  badges?: BadgeType[];
  default?: string;
  accessMode?: AccessMode;
  enum?: Record<string, string | Node | Node[]> | string[];
  examples?: Record<string, ExampleType>;
  extensions?: Record<string, unknown>;
  externalDocs?: ExternalDocsType;
  const?: string;
  properties?: Record<string, PropertyType>;
  items?: PropertyType[];
  switcher?: SwitcherType;
  /** Set by the protobuf dialect instead of `type` + `title`. */
  protoType?: ProtoTypeLabel;
  /** Set by the protobuf dialect on the entry that stands for a oneof group's members. */
  protoOneof?: string;
};

/** `array of ` + `Shelf`, linked through `schemaName` when it has a page. */
export type ProtoTypeLabel = { prefix: string; name: string; schemaName?: string };

export type BadgeType = {
  name: string;
  position?: 'before' | 'after';
  color?: string;
};

export type ExampleType = {
  summary?: string;
  description?: string | Node | Node[];
  value?: string;
};

export type RawExampleType = Omit<ExampleType, 'value'> & { value?: unknown };

export type ExternalDocsType = {
  description: string;
  url: string;
};

/** Starts the type label of every array, so a label that starts with it belongs to an array. */
export const ARRAY_TYPE_PREFIX = 'array of ';

export const switcherLabel = {
  DISCRIMINATOR: 'Discriminator',
  ONE_OF: 'One of:',
  ANY_OF: 'Any of:',
} as const;

export type SwitcherLabel = ObjectValues<typeof switcherLabel>;

export type OneOfChangeParams = {
  pointer: string;
  index: number;
};

export type SwitcherType = {
  type: 'discriminator' | 'oneOf';
  label: SwitcherLabel;
  propertyName?: string;
  jsonPointer?: string;
  options: Record<string, SwitcherOptionType>;
  /** The host is itself one of the variants: only its discriminator property is shared. */
  sharesOnlyDiscriminator?: boolean;
};

export type SwitcherOptionType = {
  isDeprecated: boolean;
  isDefaultMapping: boolean;
  isCircular?: boolean;
  description?: string | Node | Node[];
  externalDocs?: ExternalDocsType;
  constraints?: string[];
  properties?: Record<string, PropertyType>;
  items?: PropertyType[];
  switcher?: SwitcherType;
  typeLabel?: string;
  title?: string;
  schemaName?: string;
  accessMode?: AccessMode;
  enum?: Record<string, string | Node | Node[]> | string[];
};

export type SchemaProcessorDialect = {
  readonly id: string;
  process(schema: SchemaNode, document: Document, options?: SchemaProcessorOptions): PropertyType;
};

export type SchemaProcessorOptions = {
  dialectId?: string;
  rootJsonPointer?: string;
  exampleSerializer?: (value: unknown) => string;
  sortRequiredPropsFirst?: boolean;
  /** Builds the tree with proto type labels and oneof groups. */
  protobuf?: boolean;
};
