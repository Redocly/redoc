import type { PanelNode, ParameterData, ItemContentNode } from '../../types/content.js';
import type { ApiDocsOptions } from '../../types/options.js';
import type { GrpcCallKind, ProtoMethod } from '../../types/proto.js';
import type { ApiStore } from '../../types/store.js';

import { nodeTypes, panelKind, schemaKind } from '../../types/common.js';
import { httpServers } from '../../utils/grpc-servers.js';
import { buildSecurityRequirements } from '../openapi/build-code-sample-source.js';
import { parseMarkdown } from '../utils/parseMarkdown.js';
import { grpcSchemaId } from './toJsonSchema.js';

const JSON_MEDIA_TYPE = 'application/json';
const PLACEHOLDER_URL = 'http://localhost:8080';

const HEADER_SCHEMA_ID = 'grpc-header';
const ERROR_SCHEMA_ID = 'connect-error';

const CONTENT_TYPE = header('Content-Type', 'connect-content-type');
const PROTOCOL_VERSION = header('Connect-Protocol-Version', 'connect-protocol-version');

const CALL_SCHEMAS = {
  [HEADER_SCHEMA_ID]: { type: 'string' },
  [CONTENT_TYPE.schemaId]: { type: 'string', const: JSON_MEDIA_TYPE },
  [PROTOCOL_VERSION.schemaId]: { type: 'string', const: '1' },
  [ERROR_SCHEMA_ID]: {
    type: 'object',
    properties: {
      code: { type: 'string', examples: ['not_found'] },
      message: { type: 'string', examples: ['The resource was not found.'] },
    },
    required: ['code'],
  },
};

export const CONNECT_ERRORS = `## Errors

A failed call returns a JSON body with the error \`code\` and an optional \`message\` and \`details\`. The code sets the HTTP status:

| Code | HTTP status |
| --- | --- |
| \`canceled\` | 499 Client Closed Request |
| \`unknown\` | 500 Internal Server Error |
| \`invalid_argument\` | 400 Bad Request |
| \`deadline_exceeded\` | 504 Gateway Timeout |
| \`not_found\` | 404 Not Found |
| \`already_exists\` | 409 Conflict |
| \`permission_denied\` | 403 Forbidden |
| \`resource_exhausted\` | 429 Too Many Requests |
| \`failed_precondition\` | 400 Bad Request |
| \`aborted\` | 409 Conflict |
| \`out_of_range\` | 400 Bad Request |
| \`unimplemented\` | 501 Not Implemented |
| \`internal\` | 500 Internal Server Error |
| \`unavailable\` | 503 Service Unavailable |
| \`data_loss\` | 500 Internal Server Error |
| \`unauthenticated\` | 401 Unauthorized |
`;

export function showsConnect({ protocols }: ApiDocsOptions): boolean {
  return protocols?.[0] === 'connect';
}

export function registerCallSchemas(store: ApiStore): void {
  for (const [id, data] of Object.entries(CALL_SCHEMAS)) {
    store.schemaStore[id] = { id, kind: schemaKind.JSON_SCHEMA, data };
  }
}

export function connectNote(method: ProtoMethod, kind: GrpcCallKind): string | undefined {
  if (kind !== 'unary') {
    return 'Connect wraps each message of a streaming call in a binary envelope, so call this method with a Connect client instead of a plain HTTP request.';
  }
  if (method.idempotencyLevel !== 'NO_SIDE_EFFECTS') return undefined;
  return `This method has no side effects, so you can also call it with \`GET\` and the URL-encoded request message:

\`\`\`http
GET ${method.path}
  ?connect=v1
  &encoding=json
  &message={message}
\`\`\`
`;
}

export function headerNodes(options: ApiDocsOptions, overConnect: boolean): ItemContentNode[] {
  const parameters = [
    ...(overConnect ? [CONTENT_TYPE, PROTOCOL_VERSION] : []),
    ...configuredHeaders(options),
  ];
  if (parameters.length === 0) return [];
  return [
    {
      nodeType: nodeTypes.ITEM,
      variant: 'headers',
      label: 'Headers',
      labelTranslationKey: 'header',
      parameters,
    },
  ];
}

export function connectRequestPanel(
  method: ProtoMethod,
  options: ApiDocsOptions,
  { securitySchemeStore }: ApiStore,
): PanelNode {
  const servers = httpServers(options.servers);
  const body = { [JSON_MEDIA_TYPE]: { schemaId: grpcSchemaId(method.requestType) } };
  return {
    children: [
      {
        kind: panelKind.CODE_SAMPLE,
        source: {
          kind: panelKind.CODE_SAMPLE,
          operationType: 'http',
          method: 'POST',
          path: method.path,
          servers: servers.length > 0 ? servers : [{ url: PLACEHOLDER_URL }],
          parameters: {
            path: [],
            query: [],
            querystring: [],
            header: [PROTOCOL_VERSION, ...configuredHeaders(options)].map(
              ({ name, schemaId, required }) => ({
                name,
                in: 'header',
                schemaId,
                required,
              }),
            ),
            cookie: [],
          },
          security: buildSecurityRequirements(options.security, securitySchemeStore),
          requestBody: body,
        },
        ...(servers.length === options.servers?.length ? {} : { servers }),
        mediaTypeSchemas: body,
        examples: [],
      },
    ],
  };
}

export function connectResponsePanel(method: ProtoMethod): PanelNode {
  const responseCode = (code: string, schemaId: string) => ({
    code,
    mediaTypeContent: { [JSON_MEDIA_TYPE]: { schemaId } },
  });
  return {
    children: [
      {
        kind: panelKind.RESPONSE,
        responseCodes: [
          responseCode('200', grpcSchemaId(method.responseType)),
          responseCode('default', ERROR_SCHEMA_ID),
        ],
        examples: [],
      },
    ],
  };
}

function configuredHeaders(options: ApiDocsOptions): ParameterData[] {
  return (options.headers ?? [])
    .filter((entry) => entry?.name)
    .map(({ name, description, required }) => ({
      name,
      in: 'header',
      schemaId: HEADER_SCHEMA_ID,
      description: parseMarkdown(description, options),
      required,
    }));
}

function header(name: string, schemaId: string): ParameterData {
  return { name, in: 'header', schemaId };
}
