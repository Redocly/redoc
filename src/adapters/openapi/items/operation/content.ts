import type { Node } from '@redocly/markdoc';
import type {
  ApiItemContent,
  ContentNode,
  ItemContentNode,
  MediaTypeContent,
  PanelNode,
  ParameterData,
  SecurityRefsNode,
} from '../../../../types/content.js';
import type {
  NormalizedCallback,
  NormalizedCallbackOperation,
  OpenAPIExample,
  OpenAPIHeader,
  OpenAPIRequestBody,
  OpenAPIResponse,
  OpenAPISchema,
  OperationInfo,
} from '../../../../types/openapi.js';
import { CONTENT_MEDIA_TYPE_KEY, type ExampleType } from '../../../../types/schema.js';
import {
  type Referenced,
  contentType,
  itemVariant,
  nodeTypes,
  panelKind,
  schemaKind,
} from '../../../../types/common.js';
import {
  type DescriptionSegment,
  extractDescriptionSegments,
  isMarkdocAst,
  resolveMarkdocHeadingIds,
} from '../../../utils/markdoc.js';
import { type ParseMarkdownOptions, parseMarkdown } from '../../../utils/parseMarkdown.js';
import type { CodeSampleSource } from '../../../../services/code-samples/index.js';

import { isRbacKey, rbacFrom, readRbacScope, rbacProp } from '../../../rbac.js';

import {
  pickRenderableDescription,
  registerSchema,
  resolveContent,
  resolveRef,
  withErrorHandling,
} from '../../../helpers.js';
import { isStatusCode } from '../../../../utils/status-code.js';
import { usesItemSchema } from '../../../../utils/media-type.js';
import { normalizeBadges } from '../../../../utils/normalize-badges.js';
import { getExtensionsForDisplay } from '../../../../utils/extract-extensions.js';
import { openApiContext } from '../../buildContext.js';
import { buildCodeSampleSource } from '../../build-code-sample-source.js';
import { registerMediaTypeContent } from '../../register-media-type-content.js';
import { pickPositionalEncoding, pickStoredFormEncoding } from '../../utils/form-encoding.js';
import { securityRequirements } from '../../utils/security.js';
import { definitionCodeSamples, getOperationLabel, serversWithUrl } from '../../utils/operation.js';
import { resolveOperationServers, toPanelServer } from '../../utils/servers.js';
import { toRelativePath } from '../../../../utils/url.js';
import { encodeJsonPointerSegment } from '../../../../utils/refPointer.js';
import {
  hasOpenApiExampleValue,
  resolveOpenApiExampleValue,
} from '../../resolve-openapi-example-value.js';

const REQUEST_SECTION_DEEPLINK_SUFFIX = 'request';
const RESPONSES_SECTION_DEEPLINK_SUFFIX = 'responses';
const CALLBACKS_SECTION_DEEPLINK_SUFFIX = 'callbacks';

/**
 * Callback ids in the legacy `<name>/<verb>` shape, so previously shared links still resolve.
 * One entry is emitted per url expression, so that pair can repeat within an operation —
 * later duplicates take a `~<n>` suffix.
 *
 * The separator is deliberately not `/`: an id must never be a path-segment prefix of a
 * sibling's, or hash matching would treat `<name>/<verb>` as also naming `<name>/<verb>~1`.
 */
export function createCallbackIdFactory(): (name: string, httpVerb: string) => string {
  const seenCounts = new Map<string, number>();

  return (name, httpVerb) => {
    const base = `${name}/${httpVerb}`;
    const seen = seenCounts.get(base) ?? 0;
    seenCounts.set(base, seen + 1);
    return seen === 0 ? base : `${base}~${seen}`;
  };
}

function _buildItemContent(operationInfo: OperationInfo, pageSlug: string): ApiItemContent {
  const { options, storeCtx, basePath } = openApiContext.get();
  const operationName = getOperationLabel(operationInfo);
  const children: ContentNode[] = [];
  const isWebhook = operationInfo.isWebhook || false;

  const headerChildren: ContentNode[] = [
    {
      nodeType: nodeTypes.HEADER,
      level: 3,
      label: operationName,
      badges: operationInfo['x-badges'],
      isWebhook,
      deprecated: operationInfo.deprecated,
      showPageActions: true,
    },
  ];

  const operationExtensions = getExtensionsForDisplay(operationInfo, options.showExtensions);
  if (Object.keys(operationExtensions).length > 0) {
    headerChildren.push({
      nodeType: nodeTypes.EXTENSIONS,
      extensions: operationExtensions,
    });
  }

  children.push({
    nodeType: nodeTypes.CONTAINER,
    children: headerChildren,
    panels: [],
  });

  const definitionSamples = definitionCodeSamples(
    operationInfo['x-codeSamples'],
    getOperationLabel(operationInfo),
  );

  const ownServers =
    !isWebhook && serversWithUrl(operationInfo.servers).length > 0
      ? resolveOperationServers(operationInfo.servers, storeCtx.document).map(toPanelServer)
      : undefined;

  const requestChildren = buildRequestChildren(operationInfo, isWebhook);
  const operationId = toRelativePath(pageSlug, basePath);

  let descriptionSegments: DescriptionSegment[] = [];
  if (operationInfo.description) {
    resolveMarkdocHeadingIds(
      operationInfo.description,
      operationId,
      REQUEST_SECTION_DEEPLINK_SUFFIX,
    );
    descriptionSegments = extractDescriptionSegments(operationInfo.description, options);
  }
  const hasSchemaDefinition = descriptionSegments.some((s) => s.kind === 'schemaDefinition');

  const bodyNode = requestChildren.find(
    (child) => child.nodeType === nodeTypes.ITEM && child.variant === 'body',
  ) as ItemContentNode | undefined;

  const codeSampleSource = buildCodeSampleSourceFromContext(
    operationInfo,
    isWebhook,
    operationId || undefined,
  );
  const bodySchemaId = bodyNode?.schemaId;
  const bodyMediaTypes = bodyNode?.mediaTypes;
  const bodyMediaTypeSchemas = bodyNode?.mediaTypeSchemas;

  const bodyRbac = readRbacScope(bodyNode);

  const requestPanels: PanelNode[] = [
    {
      children: [
        {
          kind: panelKind.CODE_SAMPLE,
          source: codeSampleSource,
          definitionSamples: definitionSamples?.length ? definitionSamples : undefined,
          isWebhook,
          servers: ownServers,
          schemaId: bodySchemaId,
          exampleIds: bodyNode?.exampleIds,
          mediaTypes: bodyMediaTypes,
          mediaTypeSchemas: bodyMediaTypeSchemas,
          examples: bodyNode?.exampleIds?.map(() => ({})) ?? [],
        },
      ],
      ...rbacProp(bodyRbac),
    },
  ];

  const hasRequestSection = requestChildren.length > 0 || descriptionSegments.length > 0;

  if (hasRequestSection) {
    if (hasSchemaDefinition) {
      children.push({
        nodeType: nodeTypes.CONTAINER,
        children: [
          {
            nodeType: nodeTypes.HEADER,
            level: 4,
            label: 'Request',
            labelTranslationKey: 'request',
            deepLinkSuffix: REQUEST_SECTION_DEEPLINK_SUFFIX,
          },
        ],
        panels: [],
      });

      for (const segment of descriptionSegments) {
        if (segment.kind === 'schemaDefinition') {
          children.push(segment.node);
        } else {
          children.push({
            nodeType: nodeTypes.CONTAINER,
            children: [segment.node],
            panels: [],
          });
        }
      }

      children.push({
        nodeType: nodeTypes.CONTAINER,
        children: [...requestChildren],
        panels: requestPanels,
      });
    } else {
      children.push({
        nodeType: nodeTypes.CONTAINER,
        children: [
          {
            nodeType: nodeTypes.HEADER,
            level: 4,
            label: 'Request',
            labelTranslationKey: 'request',
            deepLinkSuffix: REQUEST_SECTION_DEEPLINK_SUFFIX,
          },
          ...descriptionSegments.map((s) => s.node),
          ...requestChildren,
        ],
        panels: requestPanels,
      });
    }
  } else {
    children.push({
      nodeType: nodeTypes.CONTAINER,
      children: [
        {
          nodeType: nodeTypes.HEADER,
          level: 4,
          label: 'Request',
          labelTranslationKey: 'request',
          deepLinkSuffix: REQUEST_SECTION_DEEPLINK_SUFFIX,
        },
        {
          nodeType: nodeTypes.EMPTY_MESSAGE,
          label: 'No request data',
          labelTranslationKey: 'noRequestData',
        },
      ],
      panels: requestPanels,
    });
  }

  if (operationInfo.responses) {
    const responsesNode = buildResponsesSection(operationInfo, options, operationId, isWebhook);
    if (responsesNode) {
      const hasAnyResponseSample = responsesNode.responses?.some(
        (response) => response.schemaId || (response.exampleIds?.length ?? 0) > 0,
      );
      const responseCodes = responsesNode?.responses?.map((response) => {
        const rbac = readRbacScope(response);
        return {
          code: response.code,
          schemaId: response.schemaId,
          exampleIds: response.exampleIds,
          mediaTypes: response.mediaTypes,
          mediaTypeContent: response.mediaTypeContent,
          ...rbacProp(rbac),
        };
      });

      const responsesPanels: PanelNode[] = [];
      if (hasAnyResponseSample) {
        responsesPanels.push({
          children: [
            {
              kind: panelKind.RESPONSE,
              // Node-level schemaId/exampleIds are reserved for codeless RESPONSE
              // panels; per-code sample data lives in responseCodes entries.
              responseCodes,
              path: codeSampleSource.path,
              httpVerb: codeSampleSource.method,
              summary: codeSampleSource.summary,
              ...(isWebhook && { isEvent: true }),
              examples: [],
            },
          ],
        });
      }

      const responsesRbac = readRbacScope(operationInfo.responses);

      children.push({
        nodeType: nodeTypes.CONTAINER,
        children: [
          {
            nodeType: nodeTypes.HEADER,
            level: 4,
            label: 'Responses',
            labelTranslationKey: 'responses',
            deepLinkSuffix: 'responses',
          },
          responsesNode,
        ],
        panels: responsesPanels.length > 0 ? responsesPanels : [],
        ...rbacProp(responsesRbac),
      });
    }
  }

  if (Array.isArray(operationInfo.callbacks) && operationInfo.callbacks.length > 0) {
    children.push(...buildCallbackSections(operationInfo, operationId));
  }

  const hasBodyExamples = requestChildren.some((child) => {
    const item = child as ItemContentNode;
    return item.variant === 'body' && ((item.exampleIds?.length ?? 0) > 0 || !!item.schemaId);
  });
  const hasSamples = hasBodyExamples || (definitionSamples?.length ?? 0) > 0;

  return {
    contentType: contentType.ITEM,
    itemVariant: itemVariant.HTTP_ITEM,
    meta: {
      name: operationName,
      deprecated: operationInfo.deprecated,
      isWebhook: operationInfo.isWebhook || false,
      pointer: operationInfo.pointer,
      hasSamples,
    },
    children,
  };
}

export const buildItemContent = withErrorHandling(getOperationLabel, _buildItemContent);

function buildCallbackSections(operationInfo: OperationInfo, operationId: string): ContentNode[] {
  const sections: ContentNode[] = [
    {
      nodeType: nodeTypes.CONTAINER,
      children: [
        {
          nodeType: nodeTypes.HEADER,
          level: 4,
          label: 'Callbacks',
          labelTranslationKey: 'callbacks',
          deepLinkSuffix: CALLBACKS_SECTION_DEEPLINK_SUFFIX,
        },
      ],
      panels: [],
    },
  ];

  const nextCallbackId = createCallbackIdFactory();
  for (const cb of operationInfo.callbacks ?? []) {
    if (!cb.operations) continue;

    for (const callback of cb.operations) {
      const httpVerb = callback.httpVerb ?? 'post';
      const callbackId = nextCallbackId(cb.name, httpVerb);
      sections.push(
        buildCallbackOperationSection(operationInfo, cb, callback, callbackId, operationId),
      );
    }
  }

  return sections;
}

function buildCallbackOperationSection(
  operationInfo: OperationInfo,
  cb: NormalizedCallback,
  callback: NormalizedCallbackOperation,
  callbackId: string,
  operationId: string,
): ContentNode {
  const { options } = openApiContext.get();
  const httpVerb = callback.httpVerb ?? 'post';

  const cbOpInfo: OperationInfo = {
    pointer: operationInfo.pointer + '/callbacks/' + cb.name + '/' + httpVerb,
    pathName: callback.pathName ?? cb.url ?? '',
    httpVerb,
    summary: callback.summary,
    deprecated: callback.deprecated,
    isWebhook: false,
    isAdditionalOperation: false,
    tags: [],
    parameters: callback.parameters,
    requestBody: callback.requestBody,
    responses: callback.responses,
    servers: callback.servers,
    security: callback.security,
  };

  const cbRequestChildren = buildRequestChildren(cbOpInfo, true);
  const cbResponsesSection = buildResponsesSection(
    cbOpInfo,
    options,
    `${operationId}/callbacks/${callbackId}`,
    true,
  );
  const contentChildren: ContentNode[] = [...cbRequestChildren];
  if (cbResponsesSection) {
    contentChildren.push(cbResponsesSection);
  }

  const cbExternalDocs = callback.externalDocs as { url: string; description?: string } | undefined;
  const cbExtensions = getExtensionsForDisplay(callback, options.showExtensions);

  let cbDescription;
  if (callback.description) {
    cbDescription = parseMarkdown(callback.description, options);
    resolveMarkdocHeadingIds(
      cbDescription ?? [],
      operationId,
      `${CALLBACKS_SECTION_DEEPLINK_SUFFIX}/${callbackId}`,
    );
  }

  const callbackItem = {
    httpVerb,
    pathName: cbOpInfo.pathName,
    summary: cbOpInfo.summary,
    operationId: typeof callback.operationId === 'string' ? callback.operationId : undefined,
    description: cbDescription,
    deprecated: cbOpInfo.deprecated,
    callbackName: cb.name,
    callbackId,
    externalDocs: cbExternalDocs
      ? {
          url: cbExternalDocs.url,
          description: cbExternalDocs.description,
        }
      : undefined,
    extensions: Object.keys(cbExtensions).length > 0 ? cbExtensions : undefined,
    contentChildren: contentChildren.length > 0 ? contentChildren : undefined,
  };

  const cbBodyNode = cbRequestChildren.find(
    (child) => child.nodeType === nodeTypes.ITEM && child.variant === 'body',
  ) as ItemContentNode | undefined;
  const opPanels = buildCallbackPayloadPanels(callback, cbOpInfo, callbackId, cbBodyNode);

  const cbRbac = readRbacScope(cb);
  return {
    nodeType: nodeTypes.CONTAINER,
    children: [
      {
        nodeType: nodeTypes.ITEM,
        variant: 'callback',
        callback: callbackItem,
        pointer: operationInfo.pointer + '/callbacks',
      },
    ],
    panels: opPanels,
    ...rbacProp(cbRbac),
  };
}

function buildCallbackPayloadPanels(
  callback: NormalizedCallbackOperation,
  cbOpInfo: OperationInfo,
  callbackId: string,
  cbBodyNode: ItemContentNode | undefined,
): PanelNode[] {
  const opPanels: PanelNode[] = [];
  if (!callback.requestBody || !('content' in callback.requestBody)) return opPanels;

  const cbMediaTypes = cbBodyNode?.mediaTypes ?? [];
  const cbMediaTypeSchemas = cbBodyNode?.mediaTypeSchemas ?? {};
  if (cbMediaTypes.length === 0) return opPanels;

  const cbHasExamples = Object.values(cbMediaTypeSchemas).some(
    (entry) => entry.schemaId || entry.exampleIds,
  );
  const cbDefSamples = definitionCodeSamples(callback['x-codeSamples'], callbackId);
  const cbHasSamples = cbHasExamples || (cbDefSamples?.length ?? 0) > 0;

  if (!cbHasSamples) return opPanels;

  const cbServers = serversWithUrl(
    callback.servers as
      | {
          url?: string;
          name?: string;
          description?: string;
          variables?: Record<string, { default?: string }>;
        }[]
      | undefined,
  ).map((s) =>
    Object.assign(
      { url: s.url, name: s.name, description: s.description, variables: s.variables },
      rbacFrom(s),
    ),
  );

  opPanels.push({
    children: [
      {
        kind: panelKind.CALLBACK_PAYLOAD,
        callbackName: callbackId,
        path: cbOpInfo.pathName,
        httpVerb: cbOpInfo.httpVerb,
        servers: cbServers.length ? cbServers : undefined,
        definitionSamples: cbDefSamples,
        mediaTypes: cbMediaTypes.length > 0 ? cbMediaTypes : undefined,
        mediaTypeSchemas:
          Object.keys(cbMediaTypeSchemas).length > 0 ? cbMediaTypeSchemas : undefined,
        examples: [],
      },
    ],
  });

  return opPanels;
}

function buildResponseHeadersSchema(
  headers: OpenAPIResponse['headers'],
  doc: Record<string, unknown>,
): OpenAPISchema | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const { resolver } = openApiContext.get().storeCtx;

  const sectionRbac = readRbacScope(headers);
  const properties: Record<string, OpenAPISchema> = {};
  const required: string[] = [];

  for (const [name, rawHeader] of Object.entries(headers)) {
    if (isRbacKey(name)) continue;
    const resolvedHeader: OpenAPIHeader = resolveRef<OpenAPIHeader>(doc, rawHeader) ?? {};

    const headerContent = resolveContent(doc, resolvedHeader);
    const firstMime = headerContent ? Object.keys(headerContent)[0] : undefined;
    const firstContentEntry = firstMime ? headerContent?.[firstMime] : undefined;
    const headerSchemaSource =
      resolvedHeader.schema ?? firstContentEntry?.schema ?? firstContentEntry?.itemSchema;

    const resolvedSchema = resolver.schema(headerSchemaSource) as OpenAPISchema | undefined;
    if (!resolvedSchema) continue;

    const headerExamples = resolveOpenApiExamplesMap(resolvedHeader.examples, doc);

    const headerRbac = readRbacScope(rawHeader) ?? readRbacScope(resolvedHeader) ?? sectionRbac;

    properties[name] = {
      ...resolvedSchema,
      ...(resolvedHeader.description !== undefined && {
        description: resolvedHeader.description,
      }),
      ...(resolvedHeader.example !== undefined && { example: resolvedHeader.example }),
      ...(headerExamples && { examples: headerExamples }),
      ...(firstMime && !resolvedHeader.schema && { [CONTENT_MEDIA_TYPE_KEY]: firstMime }),
      ...rbacProp(headerRbac),
    };

    if (resolvedHeader.required) {
      required.push(name);
    }
  }

  if (Object.keys(properties).length === 0) return undefined;

  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

function normalizeOpenApiDescription(value: unknown): string | Node | Node[] | undefined {
  if (typeof value === 'string') {
    return value;
  }
  return isMarkdocAst(value) ? value : undefined;
}

function toParameterData(params: Array<Record<string, unknown>>): ParameterData[] {
  const { storeCtx, options } = openApiContext.get();
  const doc = storeCtx.document;
  return params.map((param) => {
    const rawSchema = param.schema;
    let data: Record<string, unknown> = {};
    let firstMime: string | undefined;
    if (rawSchema && typeof rawSchema === 'object') {
      data = rawSchema as Record<string, unknown>;
    } else if (param.content && typeof param.content === 'object') {
      const contentMap = resolveContent(doc, param) ?? {};
      firstMime = Object.keys(contentMap)[0];
      const inner = firstMime ? contentMap[firstMime]?.schema : undefined;
      if (inner && typeof inner === 'object') {
        data = inner;
      }
    }
    const schemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
      kind: schemaKind.JSON_SCHEMA,
      data,
    });
    const badges =
      normalizeBadges(param['x-badges']) ??
      normalizeBadges((data as { 'x-badges'?: unknown })['x-badges']);
    const extensions = getExtensionsForDisplay(param, options.showExtensions);
    return {
      name: String(param.name ?? ''),
      in: typeof param.in === 'string' ? param.in : undefined,
      ...(typeof param.style === 'string' && { style: param.style }),
      ...(typeof param.explode === 'boolean' && { explode: param.explode }),
      ...(firstMime && { serializationMime: firstMime }),
      schemaId,
      description: normalizeOpenApiDescription(param.description),
      required: param.required === true ? true : undefined,
      deprecated: param.deprecated === true ? true : undefined,
      example: param.example,
      examples: resolveOpenApiExamplesMap(param.examples, doc),
      ...(badges?.length ? { badges } : {}),
      ...(Object.keys(extensions).length ? { extensions } : {}),
      ...rbacProp(readRbacScope(param)),
    };
  });
}

function resolveOpenApiExamplesMap(
  rawExamples: unknown,
  doc: Record<string, unknown>,
): Record<string, ExampleType> | undefined {
  if (!rawExamples || typeof rawExamples !== 'object') return undefined;

  const result: Record<string, ExampleType> = {};
  for (const [name, rawExample] of Object.entries(rawExamples as Record<string, unknown>)) {
    if (!rawExample || typeof rawExample !== 'object') continue;
    const example = (resolveRef(doc, rawExample) ?? rawExample) as OpenAPIExample;
    if (!hasOpenApiExampleValue(example)) continue;
    const value = resolveOpenApiExampleValue(example);
    result[name] = {
      ...(typeof example.summary === 'string' && { summary: example.summary }),
      ...(example.description !== undefined && {
        description: pickRenderableDescription(example.description),
      }),
      ...(value !== undefined && {
        value: typeof value === 'string' ? value : JSON.stringify(value),
      }),
    };
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function buildRequestChildren(operationInfo: OperationInfo, isEvent?: boolean): ContentNode[] {
  const { storeCtx, options } = openApiContext.get();
  const children: ContentNode[] = [];
  const doc = storeCtx.document;

  const securitySection = buildOperationSecuritySection(operationInfo);
  if (securitySection) {
    children.push(securitySection);
  }

  if (operationInfo.parameters && Array.isArray(operationInfo.parameters)) {
    const rawParams = operationInfo.parameters as Array<Record<string, unknown>>;
    const params = rawParams.map((param) => storeCtx.resolver.parameter(param));
    const headerParams = params.filter((param) => param.in === 'header');
    const queryParams = params.filter((param) => param.in === 'query');
    const pathParams = params.filter((param) => param.in === 'path');
    const cookieParams = params.filter((param) => param.in === 'cookie');
    const querystringParams = params.filter((param) => param.in === 'querystring');
    const querystringRegular = querystringParams.filter(
      (param) => !param.content || typeof param.content !== 'object',
    );
    const querystringWithContent = querystringParams.filter(
      (param) => param.content && typeof param.content === 'object',
    );
    const hasQuerystringParams = querystringParams.length > 0;

    if (pathParams.length > 0) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'path',
        label: 'Path',
        labelTranslationKey: 'path',
        parameters: toParameterData(pathParams),
        pointer: operationInfo.pointer + '/parameters',
      });
    }

    if (queryParams.length > 0 && !hasQuerystringParams) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'query',
        label: 'Query',
        labelTranslationKey: 'query',
        parameters: toParameterData(queryParams),
        pointer: operationInfo.pointer + '/parameters',
      });
    }

    if (querystringRegular.length > 0) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'querystring',
        label: 'Query String',
        labelTranslationKey: 'querystring',
        parameters: toParameterData(querystringRegular),
        pointer: operationInfo.pointer + '/parameters',
      });
    }

    for (const param of querystringWithContent) {
      const contentMap = resolveContent(doc, param) ?? {};
      const mediaTypes = Object.keys(contentMap);
      const mediaTypeSchemas: Record<string, MediaTypeContent> = {};

      for (const mediaType of mediaTypes) {
        const entry = contentMap[mediaType];
        if (!entry) continue;
        mediaTypeSchemas[mediaType] = registerMediaTypeContent(storeCtx, entry, undefined);
      }

      const firstMediaType = mediaTypes[0];
      const firstEntry = firstMediaType ? mediaTypeSchemas[firstMediaType] : undefined;
      const description = parseMarkdown(
        param.description as string | Node | Node[] | undefined,
        options,
      );

      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'querystring-body',
        label: String(param.name ?? ''),
        required: param.required === true ? true : undefined,
        mediaTypes: mediaTypes.length > 0 ? mediaTypes : undefined,
        mediaTypeSchemas: Object.keys(mediaTypeSchemas).length > 0 ? mediaTypeSchemas : undefined,
        schemaId: firstEntry?.schemaId,
        exampleIds: firstEntry?.exampleIds,
        pointer: operationInfo.pointer + '/parameters',
        ...(description !== undefined ? { description } : {}),
        ...rbacProp(readRbacScope(param)),
      });
    }

    if (cookieParams.length > 0) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'cookies',
        label: 'Cookies',
        labelTranslationKey: 'cookie',
        parameters: toParameterData(cookieParams),
        pointer: operationInfo.pointer + '/parameters',
      });
    }

    if (headerParams.length > 0) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'headers',
        label: 'Headers',
        labelTranslationKey: 'header',
        parameters: toParameterData(headerParams),
        pointer: operationInfo.pointer + '/parameters',
      });
    }
  }

  if (operationInfo.requestBody) {
    const requestBody: OpenAPIRequestBody =
      resolveRef<OpenAPIRequestBody>(doc, operationInfo.requestBody) ?? {};
    const bodyContent = resolveContent(doc, requestBody);
    const mediaTypes = bodyContent ? Object.keys(bodyContent) : undefined;

    let schemaId: string | undefined;
    let exampleIds: string[] | undefined;
    let mediaTypeSchemas: Record<string, MediaTypeContent> | undefined;

    if (bodyContent && mediaTypes) {
      mediaTypeSchemas = {};
      for (const mediaType of mediaTypes) {
        const entry = bodyContent[mediaType];
        if (!entry) continue;
        const encoding = pickStoredFormEncoding(mediaType, entry, doc);
        mediaTypeSchemas[mediaType] = {
          ...registerMediaTypeContent(
            storeCtx,
            entry,
            `${operationInfo.pointer}/requestBody/content/${encodeJsonPointerSegment(mediaType)}`,
          ),
          ...(encoding && { encoding }),
          ...pickPositionalEncoding(mediaType, entry, doc),
          ...(usesItemSchema(entry) && { isItemSchema: true }),
        };
      }

      const firstMediaType = mediaTypes[0];
      const firstEntry = firstMediaType ? mediaTypeSchemas[firstMediaType] : undefined;
      schemaId = firstEntry?.schemaId;
      exampleIds = firstEntry?.exampleIds;
    }

    const bodyDescription = parseMarkdown(requestBody.description, options);

    const bodyRbac = readRbacScope(operationInfo.requestBody) ?? readRbacScope(requestBody);

    children.push({
      nodeType: nodeTypes.ITEM,
      variant: 'body',
      label: 'Request Body',
      labelTranslationKey: 'body',
      required: requestBody.required,
      ...(isEvent && { isEvent: true }),
      mediaTypes,
      mediaTypeSchemas,
      schemaId,
      exampleIds,
      pointer: operationInfo.pointer + '/requestBody',
      ...(bodyDescription !== undefined ? { description: bodyDescription } : {}),
      ...rbacProp(bodyRbac),
    });
  }

  return children;
}

function buildResponsesSection(
  operationInfo: OperationInfo,
  markdownOptions: ParseMarkdownOptions,
  operationId: string,
  isEvent?: boolean,
): ItemContentNode | undefined {
  if (!operationInfo.responses) return undefined;

  const { storeCtx } = openApiContext.get();
  const doc = storeCtx?.document ?? {};
  const encodesResponses = allowsResponseEncoding(doc.openapi);
  const responses = operationInfo.responses as Record<string, unknown>;
  const responseEntries = Object.entries(responses).filter(([code]) => isStatusCode(code));
  const responsesList = responseEntries.map(([code, rawResponse]) => {
    const response =
      resolveRef<OpenAPIResponse>(doc, rawResponse as Referenced<OpenAPIResponse>) ??
      (rawResponse as OpenAPIResponse);
    const responseRbac = readRbacScope(rawResponse) ?? readRbacScope(response);
    const responseContent = resolveContent(doc, response);
    const allMediaTypes = responseContent ? Object.keys(responseContent) : [];
    const firstMediaType = allMediaTypes[0];

    let schemaId: string | undefined;
    let exampleIds: string[] | undefined;
    let headerSchemaId: string | undefined;
    let mediaTypeContent: Record<string, MediaTypeContent> | undefined;

    if (responseContent && allMediaTypes.length > 0) {
      mediaTypeContent = {};
      for (const mediaType of allMediaTypes) {
        const entry = responseContent[mediaType];
        if (!entry) continue;
        const encoding = encodesResponses
          ? pickStoredFormEncoding(mediaType, entry, doc)
          : undefined;
        mediaTypeContent[mediaType] = {
          ...registerMediaTypeContent(
            storeCtx,
            entry,
            `${operationInfo.pointer}/responses/${encodeJsonPointerSegment(code)}/content/${encodeJsonPointerSegment(mediaType)}`,
          ),
          ...(encoding && { encoding }),
          ...(encodesResponses && pickPositionalEncoding(mediaType, entry, doc)),
          ...(usesItemSchema(entry) && { isItemSchema: true }),
        };
      }

      const firstMediaTypeContent = firstMediaType ? mediaTypeContent[firstMediaType] : undefined;
      schemaId = firstMediaTypeContent?.schemaId;
      exampleIds = firstMediaTypeContent?.exampleIds;
    }

    const responseHeadersSchema = buildResponseHeadersSchema(response.headers, doc);
    if (responseHeadersSchema) {
      headerSchemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
        kind: schemaKind.JSON_SCHEMA,
        data: responseHeadersSchema,
      });
    }

    let description;
    if (response.description) {
      description = parseMarkdown(response.description, markdownOptions);
      resolveMarkdocHeadingIds(
        description ?? [],
        operationId,
        `${RESPONSES_SECTION_DEEPLINK_SUFFIX}/${code}`,
      );
    }
    // Response `x-summary` renders above the description. Emit `undefined` when absent to keep
    // the node lean.
    const summary = response['x-summary']
      ? parseMarkdown(response['x-summary'], markdownOptions)
      : undefined;
    if (summary) {
      resolveMarkdocHeadingIds(
        summary,
        operationId,
        `${RESPONSES_SECTION_DEEPLINK_SUFFIX}/${code}/summary`,
      );
    }
    return Object.assign(
      {
        code,
        summary,
        description,
        mediaType: firstMediaType,
        mediaTypes: allMediaTypes.length > 0 ? allMediaTypes : undefined,
        mediaTypeContent,
        schemaId,
        exampleIds,
        headers: response.headers,
        headerSchemaId,
      },
      rbacProp(responseRbac),
    );
  });

  return {
    nodeType: nodeTypes.ITEM,
    variant: 'responses',
    responses: responsesList,
    pointer: operationInfo.pointer + '/responses',
    ...(isEvent && { isEvent: true }),
  };
}

function allowsResponseEncoding(openapi: unknown): boolean {
  const [major = 0, minor = 0] = String(openapi ?? '')
    .split('.')
    .map(Number);
  return major > 3 || (major === 3 && minor >= 2);
}

function buildOperationSecuritySection(operationInfo: OperationInfo): SecurityRefsNode | undefined {
  const { storeCtx } = openApiContext.get();
  const rawSchemes = (storeCtx.document.components as Record<string, unknown> | undefined)
    ?.securitySchemes as Record<string, unknown> | undefined;

  const requirements = (securityRequirements(operationInfo.security) ?? []).flatMap(
    (securityRequirement) => {
      const schemes = Object.entries(securityRequirement)
        .filter(([name]) => name)
        .map(([name, scopes]) =>
          Object.assign(
            { id: name, scopes: Array.isArray(scopes) ? scopes : undefined },
            rbacProp(
              readRbacScope(rawSchemes?.[name]) ??
                readRbacScope(storeCtx.securitySchemeStore[name]),
            ),
          ),
        );
      return schemes.length > 0 ? [{ schemes }] : [];
    },
  );

  return requirements.length > 0 ? { nodeType: nodeTypes.SECURITY_REFS, requirements } : undefined;
}

function buildCodeSampleSourceFromContext(
  operationInfo: OperationInfo,
  isWebhook?: boolean,
  href?: string,
): CodeSampleSource {
  const { storeCtx } = openApiContext.get();
  if (!storeCtx) {
    throw new Error('OpenAPI store context is not initialized');
  }
  return buildCodeSampleSource(operationInfo, storeCtx, isWebhook, href);
}
