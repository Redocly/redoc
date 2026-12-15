import type { Node } from '@redocly/markdoc';

/** The comment text from the parser; a host may replace it with its parsed Markdoc AST before the build. */
export type ProtoDescription = string | Node | Node[];

export type ProtoScalarType =
  | 'double'
  | 'float'
  | 'int32'
  | 'int64'
  | 'uint32'
  | 'uint64'
  | 'sint32'
  | 'sint64'
  | 'fixed32'
  | 'fixed64'
  | 'sfixed32'
  | 'sfixed64'
  | 'bool'
  | 'string'
  | 'bytes';

/**
 * Type references are fully qualified names without the leading dot (`acme.v1.Invoice`), except a
 * type that only a missing import declares: it keeps the name as written (`Invoice`,
 * `.acme.v1.Invoice`).
 */
export type ProtoDefinition = {
  entry: string;
  syntax: 'proto2' | 'proto3' | 'editions';
  edition?: string;
  package?: string;
  files: ProtoFile[];
  services: ProtoService[];
  /** Declared in the entry file first, then the ones reached from other files; nested ones flattened. */
  messages: ProtoMessage[];
  enums: ProtoEnum[];
};

export type ProtoFile = {
  path: string;
  importRoot?: string;
  package?: string;
  syntax: ProtoDefinition['syntax'];
  edition?: string;
  imports: string[];
  /** The files `import weak` names, not listed in `imports`. */
  weakImports?: string[];
  bundled?: boolean;
  /** File-level options such as `go_package` or `java_package`. */
  options?: ProtoOptions;
};

export type ProtoService = {
  name: string;
  fullName: string;
  file: string;
  description?: ProtoDescription;
  deprecated?: boolean;
  methods: ProtoMethod[];
  options?: ProtoOptions;
};

export type ProtoMethod = {
  name: string;
  path: string;
  description?: ProtoDescription;
  deprecated?: boolean;
  requestType: string;
  responseType: string;
  requestStream: boolean;
  responseStream: boolean;
  idempotencyLevel?: 'NO_SIDE_EFFECTS' | 'IDEMPOTENT';
  http?: ProtoHttpRule[];
  options?: ProtoOptions;
};

export type ProtoHttpRule = {
  method: string;
  path: string;
  body?: string;
  responseBody?: string;
};

export type ProtoMessage = {
  name: string;
  fullName: string;
  file: string;
  parent?: string;
  description?: ProtoDescription;
  deprecated?: boolean;
  fields: ProtoField[];
  oneofs: ProtoOneof[];
  reserved?: ProtoReserved;
  extensionRanges?: ProtoRange[];
  options?: ProtoOptions;
};

export type ProtoField = {
  name: string;
  jsonName: string;
  number: number;
  type: string;
  /** `scalar` also for a type that only a missing import declares; `type` is then its written name. */
  typeKind: 'scalar' | 'message' | 'enum';
  cardinality: 'singular' | 'optional' | 'required' | 'repeated' | 'map';
  keyType?: ProtoScalarType;
  oneof?: string;
  description?: ProtoDescription;
  deprecated?: boolean;
  defaultValue?: string | number | boolean;
  /** A proto2 `group`: the field declares its message type, named `type`, in place. */
  group?: boolean;
  options?: ProtoOptions;
};

export type ProtoOneof = {
  name: string;
  description?: string;
  fields: string[];
};

export type ProtoEnum = {
  name: string;
  fullName: string;
  file: string;
  parent?: string;
  description?: ProtoDescription;
  deprecated?: boolean;
  values: ProtoEnumValue[];
  reserved?: ProtoReserved;
  options?: ProtoOptions;
};

export type ProtoEnumValue = {
  name: string;
  number: number;
  description?: ProtoDescription;
  deprecated?: boolean;
  aliasOf?: string;
};

/** Inclusive. */
export type ProtoRange = { start: number; end: number | 'max' };

export type ProtoReserved = { ranges: ProtoRange[]; names: string[] };

export type ProtoOptions = Record<string, unknown>;

export type GrpcCallKind = 'unary' | 'server-stream' | 'client-stream' | 'bidi-stream';

/** Enough to address one method from client code. */
export type GrpcCallSource = {
  /** Fully qualified. */
  service: string;
  method: string;
  kind: GrpcCallKind;
  /** The file declaring the service, as a key of `ApiStore.grpcFiles`. */
  file: string;
};

export type GrpcFileInfo = { package?: string; goPackage?: string; importRoot?: string };

/** A method's call kind and its request and response messages, fully qualified. */
export type GrpcSignature = { kind: GrpcCallKind; request: string; response: string };
