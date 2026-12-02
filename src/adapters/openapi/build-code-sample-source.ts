import type {
  OpenAPIExample,
  OpenAPIMediaType,
  OpenAPISecurityRequirement,
  OperationInfo,
  OpenApiStoreContext,
} from '../../types/openapi.js';
import {
  type Referenced,
  type SecuritySchemeType,
  type securitySchemeType,
  panelKind,
  schemaKind,
} from '../../types/common.js';
import type {
  CodeSampleSource,
  MediaTypeEntry,
  ParameterEntry,
  SecurityRequirement,
  ServerEntry,
} from '../../services/code-samples/index.js';

import { isRecord, registerSchema, resolveContent, resolveRef } from '../helpers.js';
import { isStatusCode } from '../../utils/status-code.js';
import { usesItemSchema } from '../../utils/media-type.js';
import { securityRequirements } from './utils/security.js';
import { encodeJsonPointerSegment } from '../../utils/refPointer.js';
import { pickFormFieldEncoding, pickPositionalEncoding } from './utils/form-encoding.js';
import { registerMediaTypeContent } from './register-media-type-content.js';
import { parameterList } from './utils/operation.js';
import { resolveOperationServers, toServerEntry } from './utils/servers.js';
import {
  hasOpenApiExampleValue,
  resolveOpenApiExampleValue,
} from './resolve-openapi-example-value.js';

function pickNamedExampleValue(
  examples: Record<string, unknown> | undefined,
  doc: Record<string, unknown>,
): unknown {
  for (const rawNamedExample of Object.values(examples ?? {})) {
    if (!rawNamedExample || typeof rawNamedExample !== 'object') continue;
    const resolvedNamedExample =
      resolveRef<OpenAPIExample>(doc, rawNamedExample) ?? rawNamedExample;
    if (hasOpenApiExampleValue(resolvedNamedExample)) {
      return resolveOpenApiExampleValue(resolvedNamedExample);
    }
  }
  return undefined;
}

export function buildCodeSampleSource(
  operationInfo: OperationInfo,
  storeCtx: OpenApiStoreContext,
  isWebhook?: boolean,
  href?: string,
): CodeSampleSource {
  const doc = storeCtx?.document ?? {};
  const requirements = securityRequirements(operationInfo.security);
  const opServers = buildOperationServers(operationInfo, doc);
  const paramsByLocation = buildParametersByLocation(operationInfo, doc, storeCtx);
  const security = buildSecurityRequirements(requirements, storeCtx);
  const requestBodyMap = buildRequestBodyMap(operationInfo, doc, storeCtx);

  const responsesMap = (operationInfo as Record<string, unknown>).responses;
  const responseCodes = responsesMap ? Object.keys(responsesMap).filter(isStatusCode) : undefined;

  return {
    kind: panelKind.CODE_SAMPLE,
    operationType: isWebhook ? 'webhook' : 'http',
    method: operationInfo.httpVerb?.toUpperCase() ?? 'GET',
    path: operationInfo.pathName ?? '/',
    servers: opServers,
    parameters: paramsByLocation,
    security,
    requestBody: requestBodyMap,
    responseCodes,
    pointer: operationInfo.pathName,
    ...(href && { href }),
    ...(operationInfo.operationId && { openApiOperationId: operationInfo.operationId }),
    ...(operationInfo.summary && { summary: operationInfo.summary }),
  };
}

function buildOperationServers(
  operationInfo: OperationInfo,
  doc: Record<string, unknown>,
): ServerEntry[] {
  const opServers = resolveOperationServers(operationInfo.servers, doc).map(toServerEntry);
  return opServers.length > 0 ? opServers : [{ url: '/' }];
}

/**
 * The parameter's documented example, or `undefined` when nothing is documented. Picks the first
 * non-null of the parameter `example`, the first named `examples` value and the schema `example`.
 * In a query, a `null` with nothing else documented is an empty value; the schema's `const`,
 * `examples`, `enum` or `default` outranks it. In other locations `null` documents nothing.
 */
function pickParameterExample(
  loc: ParameterEntry['in'],
  paramExample: unknown,
  namedExample: unknown,
  schema: Record<string, unknown> | undefined,
): unknown {
  const schemaExample = schema && 'example' in schema ? schema.example : undefined;
  const candidates = [paramExample, namedExample, schemaExample];
  const value = candidates.find((candidate) => candidate != null);
  if (value !== undefined || loc !== 'query' || !candidates.includes(null)) return value;
  return schema && declaresSchemaValue(schema) ? undefined : null;
}

function declaresSchemaValue(schema: Record<string, unknown>): boolean {
  return (
    schema.const !== undefined ||
    (Array.isArray(schema.examples) && schema.examples.length > 0) ||
    (Array.isArray(schema.enum) && schema.enum.length > 0) ||
    schema.default !== undefined
  );
}

function buildParametersByLocation(
  operationInfo: OperationInfo,
  doc: Record<string, unknown>,
  storeCtx: OpenApiStoreContext,
): CodeSampleSource['parameters'] {
  const rawParams = parameterList(operationInfo.parameters) ?? [];
  const allParams = rawParams.map((p) => storeCtx.resolver.parameter(p)) as {
    name?: string;
    in?: string;
    schema?: Record<string, unknown>;
    content?: Record<string, Referenced<OpenAPIMediaType>>;
    example?: unknown;
    examples?: Record<string, unknown>;
    required?: boolean;
    allowEmptyValue?: boolean;
    style?: string;
    explode?: boolean;
    allowReserved?: boolean;
  }[];

  const paramsByLocation: CodeSampleSource['parameters'] = {
    path: [],
    query: [],
    querystring: [],
    header: [],
    cookie: [],
  };

  for (const param of allParams) {
    const loc = param.in as ParameterEntry['in'] | undefined;
    if (!loc || !paramsByLocation[loc]) continue;

    const paramContent = resolveContent(doc, param);
    const serializationMime = paramContent ? Object.keys(paramContent)[0] : undefined;
    const rawEffectiveSchema =
      serializationMime && paramContent
        ? (paramContent[serializationMime]?.schema as Record<string, unknown> | undefined)
        : param.schema;

    const effectiveSchema = storeCtx.resolver.schema(rawEffectiveSchema);

    let schemaId: string | undefined;
    if (effectiveSchema && storeCtx) {
      schemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
        kind: schemaKind.JSON_SCHEMA,
        data: effectiveSchema,
      });
    }

    const exampleFromNamedExamples = pickNamedExampleValue(param.examples, doc);

    const mediaType = serializationMime ? paramContent?.[serializationMime] : undefined;
    const exampleFromMediaType =
      mediaType?.example !== undefined
        ? mediaType.example
        : pickNamedExampleValue(mediaType?.examples, doc);

    paramsByLocation[loc].push({
      name: param.name ?? '',
      in: loc,
      required: param.required,
      example: pickParameterExample(
        loc,
        param.example,
        exampleFromNamedExamples !== undefined ? exampleFromNamedExamples : exampleFromMediaType,
        isRecord(effectiveSchema) ? effectiveSchema : undefined,
      ),
      // `allowEmptyValue` applies to query parameters only.
      ...(loc === 'query' && param.allowEmptyValue && { allowEmptyValue: true }),
      schemaId,
      serializationMime,
      style: param.style,
      explode: param.explode,
      allowReserved: param.allowReserved,
    });
  }

  return paramsByLocation;
}

function buildSecurityRequirements(
  securityArr: OpenAPISecurityRequirement[] | undefined,
  storeCtx: OpenApiStoreContext,
): SecurityRequirement[] {
  const security: SecurityRequirement[] = [];
  if (!securityArr || !storeCtx) return security;

  for (const req of securityArr) {
    const schemeNames = Object.keys(req);
    const schemes = schemeNames
      .map((name) => storeCtx.securitySchemeStore[name])
      .filter(Boolean)
      .map((scheme) => ({
        id: scheme.id,
        type: scheme.type as Exclude<SecuritySchemeType, typeof securitySchemeType.MUTUAL_TLS>,
        name: scheme.paramName,
        in: scheme.in as Exclude<typeof scheme.in, 'user' | 'password'>,
        scheme: scheme.scheme,
        bearerFormat: scheme.bearerFormat,
        openIdConnectUrl: scheme.openIdConnectUrl,
        flows: scheme.flows,
      }));
    if (schemes.length > 0) {
      const scopes = schemeNames.flatMap((name) => req[name] ?? []);
      security.push({ schemes, scopes });
    }
  }

  return security;
}

function buildRequestBodyMap(
  operationInfo: OperationInfo,
  doc: Record<string, unknown>,
  storeCtx: OpenApiStoreContext,
): Record<string, MediaTypeEntry> | undefined {
  const rawRequestBody = operationInfo.requestBody as Record<string, unknown> | undefined;
  const requestBody = rawRequestBody
    ? (resolveRef(doc, rawRequestBody) ?? rawRequestBody)
    : undefined;
  const rbContent = resolveContent(doc, requestBody);

  if (!rbContent || !storeCtx) return undefined;

  const requestBodyMap: Record<string, MediaTypeEntry> = {};
  for (const [mediaType, content] of Object.entries(rbContent)) {
    const encoding = pickFormFieldEncoding(mediaType, content.encoding, doc, content.schema);
    requestBodyMap[mediaType] = {
      ...registerMediaTypeContent(
        storeCtx,
        content,
        operationInfo.pointer &&
          `${operationInfo.pointer}/requestBody/content/${encodeJsonPointerSegment(mediaType)}`,
      ),
      ...(encoding && { encoding }),
      ...pickPositionalEncoding(mediaType, content, doc),
      ...(usesItemSchema(content) && { isItemSchema: true }),
    };
  }

  return requestBodyMap;
}
