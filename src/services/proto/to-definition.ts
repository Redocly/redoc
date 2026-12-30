import protobuf from 'protobufjs';

import type {
  Enum,
  Field,
  Method,
  Namespace,
  ReflectionObject,
  Root,
  Service,
  Type,
} from 'protobufjs';
import type {
  ProtoDefinition,
  ProtoEnum,
  ProtoField,
  ProtoHttpRule,
  ProtoMessage,
  ProtoMethod,
  ProtoOptions,
  ProtoRange,
  ProtoReserved,
  ProtoScalarType,
  ProtoService,
} from '../../types/proto.js';

import { isRecord } from '../../utils/is-record.js';
import { toJsonName } from './json-name.js';

type DefinitionMeta = Pick<ProtoDefinition, 'entry' | 'files' | 'syntax' | 'edition'>;

/** protobuf.js parses `max` as the largest field number, in enum ranges too. */
const PARSED_MAX = 0x1fffffff;
const MAX_ENUM_NUMBER = 0x7fffffff;

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'patch'] as const;

const MODELED_OPTIONS = {
  field: ['deprecated', 'json_name', 'default', 'proto3_optional'],
  method: ['deprecated', 'idempotency_level', '(google.api.http)'],
  enum: ['deprecated', 'allow_alias'],
  other: ['deprecated'],
};

export function toProtoDefinition(root: Root, meta: DefinitionMeta): ProtoDefinition {
  const services: ProtoService[] = [];
  const messages = new Map<string, ProtoMessage>();
  const enums = new Map<string, ProtoEnum>();
  const reached: Array<Type | Enum> = [];

  const add = (object: Type | Enum): void => {
    if (object instanceof protobuf.Type) {
      messages.set(fullNameOf(object), toMessage(object));
      for (const field of fieldsOf(object)) {
        if (field.resolvedType) reached.push(field.resolvedType);
      }
    } else {
      enums.set(fullNameOf(object), toEnum(object));
    }
  };

  forEachDeclaration(root, (object) => {
    if (object.filename !== meta.entry) return;
    if (object instanceof protobuf.Service) {
      services.push(toService(object));
      for (const method of object.methodsArray) {
        if (method.resolvedRequestType) reached.push(method.resolvedRequestType);
        if (method.resolvedResponseType) reached.push(method.resolvedResponseType);
      }
    } else {
      add(object);
    }
  });

  // `reached` grows while it is walked: each added message queues the types of its fields.
  for (let index = 0; index < reached.length; index++) {
    const object = reached[index];
    const name = fullNameOf(object);
    if (!messages.has(name) && !enums.has(name)) add(object);
  }

  return {
    entry: meta.entry,
    syntax: meta.syntax,
    edition: meta.edition,
    package: meta.files[0]?.package,
    files: meta.files,
    services,
    messages: [...messages.values()],
    enums: [...enums.values()],
  };
}

function forEachDeclaration(
  namespace: Namespace,
  visit: (object: Service | Type | Enum) => void,
): void {
  for (const child of namespace.nestedArray) {
    if (
      child instanceof protobuf.Service ||
      child instanceof protobuf.Type ||
      child instanceof protobuf.Enum
    ) {
      visit(child);
    }
    if (child instanceof protobuf.Namespace) forEachDeclaration(child, visit);
  }
}

function toService(service: Service): ProtoService {
  const fullName = fullNameOf(service);
  return {
    name: service.name,
    fullName,
    file: fileOf(service),
    description: descriptionOf(service.comment),
    deprecated: isDeprecated(service.options),
    methods: service.methodsArray.map((method) => toMethod(method, fullName)),
    options: optionsOf(service, MODELED_OPTIONS.other),
  };
}

function toMethod(method: Method, serviceName: string): ProtoMethod {
  const options: Record<string, unknown> = method.options ?? {};
  const idempotencyLevel = options.idempotency_level;
  return {
    name: method.name,
    path: `/${serviceName}/${method.name}`,
    description: descriptionOf(method.comment),
    deprecated: isDeprecated(options),
    requestType: method.resolvedRequestType
      ? fullNameOf(method.resolvedRequestType)
      : method.requestType,
    responseType: method.resolvedResponseType
      ? fullNameOf(method.resolvedResponseType)
      : method.responseType,
    requestStream: method.requestStream === true,
    responseStream: method.responseStream === true,
    idempotencyLevel:
      idempotencyLevel === 'NO_SIDE_EFFECTS' || idempotencyLevel === 'IDEMPOTENT'
        ? idempotencyLevel
        : undefined,
    http: httpRulesOf(method),
    options: optionsOf(method, MODELED_OPTIONS.method),
  };
}

function toMessage(type: Type): ProtoMessage {
  return {
    name: type.name,
    fullName: fullNameOf(type),
    file: fileOf(type),
    parent: type.parent instanceof protobuf.Type ? fullNameOf(type.parent) : undefined,
    visibility: type.visibility,
    description: descriptionOf(type.comment),
    deprecated: isDeprecated(type.options),
    fields: fieldsOf(type).map(toField),
    oneofs: type.oneofsArray
      .filter((oneof) => !isSyntheticOneof(type, oneof.oneof))
      .map((oneof) => ({
        name: oneof.name,
        description: descriptionOf(oneof.comment),
        fields: oneof.oneof,
      })),
    reserved: toReserved(type.reserved),
    extensionRanges: type.extensions?.map(([start, end]) => toRange(start, end)),
    options: optionsOf(type, MODELED_OPTIONS.other),
  };
}

function toField(field: Field): ProtoField {
  const options: Record<string, unknown> = field.options ?? {};
  const resolved = field.resolvedType;
  const defaultValue = options.default;
  return {
    name: field.name,
    jsonName: typeof options.json_name === 'string' ? options.json_name : toJsonName(field.name),
    number: field.id,
    type: resolved ? fullNameOf(resolved) : field.type,
    typeKind: resolved instanceof protobuf.Enum ? 'enum' : resolved ? 'message' : 'scalar',
    cardinality: cardinalityOf(field),
    keyType: field instanceof protobuf.MapField ? (field.keyType as ProtoScalarType) : undefined,
    oneof: field.partOf && options.proto3_optional !== true ? field.partOf.name : undefined,
    description: descriptionOf(field.comment),
    deprecated: isDeprecated(options),
    defaultValue:
      typeof defaultValue === 'string' ||
      typeof defaultValue === 'number' ||
      typeof defaultValue === 'boolean'
        ? defaultValue
        : undefined,
    group: isGroupField(field) ? true : undefined,
    options: optionsOf(field, MODELED_OPTIONS.field),
  };
}

/** The field a proto2 `group` declares, not another field that has the group's type. */
function isGroupField(field: Field): boolean {
  const type = field.resolvedType;
  return (
    type instanceof protobuf.Type &&
    'group' in type &&
    type.group === true &&
    type.parent === field.parent &&
    field.name === protobuf.util.lcFirst(type.name)
  );
}

function cardinalityOf(field: Field): ProtoField['cardinality'] {
  if (field.map) return 'map';
  if (field.repeated) return 'repeated';
  if (field.required) return 'required';
  return field.options?.proto3_optional === true ? 'optional' : 'singular';
}

function toEnum(protoEnum: Enum): ProtoEnum {
  const valuesOptions: Record<string, unknown> = protoEnum.valuesOptions ?? {};
  const firstNameByNumber = new Map<number, string>();
  return {
    name: protoEnum.name,
    fullName: fullNameOf(protoEnum),
    file: fileOf(protoEnum),
    parent: protoEnum.parent instanceof protobuf.Type ? fullNameOf(protoEnum.parent) : undefined,
    visibility: protoEnum.visibility,
    description: descriptionOf(protoEnum.comment),
    deprecated: isDeprecated(protoEnum.options),
    values: Object.entries(protoEnum.values).map(([name, number]) => {
      const aliasOf = firstNameByNumber.get(number);
      if (aliasOf === undefined) firstNameByNumber.set(number, name);
      const valueOptions = valuesOptions[name];
      return {
        name,
        number,
        description: descriptionOf(protoEnum.comments[name]),
        deprecated: isRecord(valueOptions) ? isDeprecated(valueOptions) : undefined,
        aliasOf,
      };
    }),
    reserved: toReserved(protoEnum.reserved),
    options: optionsOf(protoEnum, MODELED_OPTIONS.enum),
  };
}

/** protobuf.js also adds each `extend` field to the extended message; those are left out. */
function fieldsOf(type: Type): Field[] {
  return type.fieldsArray.filter((field) => field.extend === undefined && !field.declaringField);
}

/** protobuf.js models a proto3 `optional` field as a oneof of its own. */
function isSyntheticOneof(type: Type, memberNames: string[]): boolean {
  return memberNames.length === 1 && type.fields[memberNames[0]]?.options?.proto3_optional === true;
}

function httpRulesOf(method: Method): ProtoHttpRule[] | undefined {
  const option = customOptionsOf(method).find(([key]) => key === '(google.api.http)')?.[1];
  if (!isRecord(option)) return undefined;
  const bindings = option.additional_bindings;
  const rules = [option, ...(Array.isArray(bindings) ? bindings : [bindings])]
    .filter(isRecord)
    .map(toHttpRule)
    .filter((rule) => rule !== undefined);
  return rules.length > 0 ? rules : undefined;
}

function toHttpRule(rule: Record<string, unknown>): ProtoHttpRule | undefined {
  const body = typeof rule.body === 'string' ? rule.body : undefined;
  const responseBody = typeof rule.response_body === 'string' ? rule.response_body : undefined;
  for (const method of HTTP_METHODS) {
    const path = rule[method];
    if (typeof path === 'string') return { method: method.toUpperCase(), path, body, responseBody };
  }
  const custom = rule.custom;
  if (isRecord(custom) && typeof custom.kind === 'string' && typeof custom.path === 'string') {
    return { method: custom.kind, path: custom.path, body, responseBody };
  }
  return undefined;
}

/** Custom options come from `parsedOptions`, which keeps their structure and every repetition. */
function optionsOf(object: ReflectionObject, modeled: string[]): ProtoOptions | undefined {
  const result: ProtoOptions = {};
  const flat: Record<string, unknown> = object.options ?? {};
  for (const [key, value] of Object.entries(flat)) {
    if (!key.startsWith('(') && !modeled.includes(key)) result[key] = value;
  }
  for (const [key, value] of customOptionsOf(object)) {
    if (modeled.includes(key)) continue;
    const previous = result[key];
    result[key] =
      previous === undefined
        ? value
        : [...(Array.isArray(previous) ? previous : [previous]), value];
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function customOptionsOf(object: ReflectionObject): Array<[string, unknown]> {
  const parsed: unknown = object.parsedOptions;
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(isRecord)
    .flatMap((entry) => Object.entries(entry))
    .filter(([key]) => key.startsWith('('));
}

function toReserved(reserved: Array<number[] | string> | undefined): ProtoReserved | undefined {
  if (!reserved?.length) return undefined;
  const ranges: ProtoRange[] = [];
  const names: string[] = [];
  for (const entry of reserved) {
    if (typeof entry === 'string') names.push(entry);
    else ranges.push(toRange(entry[0], entry[1]));
  }
  return { ranges, names };
}

function toRange(start: number, end: number): ProtoRange {
  return { start, end: end === PARSED_MAX || end >= MAX_ENUM_NUMBER ? 'max' : end };
}

function fullNameOf(object: ReflectionObject): string {
  return object.fullName.startsWith('.') ? object.fullName.slice(1) : object.fullName;
}

function fileOf(object: ReflectionObject): string {
  return object.filename ?? '';
}

function descriptionOf(comment: string | null | undefined): string | undefined {
  return comment?.trim() || undefined;
}

function isDeprecated(options: Record<string, unknown> | undefined): true | undefined {
  return options?.deprecated === true ? true : undefined;
}
