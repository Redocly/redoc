import type { ResolvedNavItem } from '@redocly/config';
import type { DocumentNode } from 'graphql';
import type { Node } from '@redocly/markdoc';
import type {
  ApiSpecType,
  AsyncApiSecuritySchemeType,
  Badge,
  BadgeData,
  ContentType,
  ItemVariant,
  SecuritySchemeIn,
  SecuritySchemeType,
  ServerData,
  SidebarLogo,
  SchemaKind,
  SchemaDialect,
} from './common.js';
import type { McpTool, McpResource, McpPrompt, OpenAPIDefinition } from './openapi.js';
import type { AsyncApiDefinition } from './asyncapi.js';
import type { ApiDocsOptions } from './options.js';
import type { ContentNode } from './content.js';
import type { GraphqlStoreMeta } from './graphql-store.js';
import type { GrpcCallSource, ProtoDefinition } from './proto.js';

export type AdapterBuildContextInput = {
  options: ApiDocsOptions;
  basePath: string;
};

export type ApiDocAdapterProps = {
  type: ApiSpecType;
  document: OpenAPIDefinition | AsyncApiDefinition | ProtoDefinition | DocumentNode;
  options: ApiDocsOptions;
  basePath: string;
};

export type StoreContext = {
  schemaStore: Record<string, SchemaEntry>;
  exampleStore: Record<string, ExampleEntry>;
  securitySchemeStore: Record<string, SecuritySchemeEntry>;
  hashIndex: Record<string, string>;
  document: Record<string, unknown>;
};

export type ApiItemContent = {
  contentType: ContentType;
  itemVariant?: ItemVariant;
  meta?: ItemMeta;
  children: ContentNode[];
  showDivider?: boolean;
};

export type BreadcrumbItem = {
  label: string;
};

export type ItemMeta = {
  name?: string;
  deprecated?: boolean;
  isWebhook?: boolean;
  hasSamples?: boolean;
  badges?: BadgeData[];
  pointer?: string;
  position?: {
    // Precomputed source position (1-based line/column). Used by formats whose source
    start: { lineNumber: number; column: number };
    end?: { lineNumber: number; column: number };
  };
  protocolTag?: { label: string; color: string };
  breadcrumbs?: BreadcrumbItem[];
  action?: 'send' | 'receive';
  actionLabel?: string;
  returnType?: string;
  /** The call a gRPC method page documents. */
  grpcCall?: GrpcCallSource;
};

export type ApiItem = ResolvedNavItem & {
  content: ApiItemContent | null;
  httpVerb?: string;
  httpVerbLabel?: string;
  /** The variant of a GraphQL item without `content`; otherwise read `content.itemVariant`. */
  itemVariant?: ItemVariant;
};

export type SchemaEntry = {
  id: string;
  kind: SchemaKind;
  /** Set on JSON Schema converted from another format; picks how the schema is shown and sampled. */
  dialect?: SchemaDialect;
  title?: string;
  data: Record<string, unknown>;
  /** Set when the entry is the boolean schema itself; `data` is then `{}`. */
  booleanSchema?: boolean;
};

export type ExampleEntry = {
  id: string;
  value: unknown;
  key?: string;
  summary?: string;
  description?: string | Node | Node[];
  mediaType?: string;
  externalValue?: string;
  /** Header values of an AsyncAPI message example. */
  headers?: Record<string, unknown>;
};

export type OAuthFlowEntry = {
  authorizationUrl?: string;
  tokenUrl?: string;
  refreshUrl?: string;
  deviceAuthorizationUrl?: string;
  scopes?: Record<string, string>;
};

export type OAuthFlowsData = {
  implicit?: { authorizationUrl?: string; refreshUrl?: string; scopes: Record<string, string> };
  password?: { tokenUrl: string; refreshUrl?: string; scopes: Record<string, string> };
  clientCredentials?: {
    tokenUrl: string;
    refreshUrl?: string;
    scopes: Record<string, string>;
  };
  authorizationCode?: {
    authorizationUrl: string;
    tokenUrl: string;
    refreshUrl?: string;
    scopes: Record<string, string>;
  };
  deviceAuthorization?: {
    deviceAuthorizationUrl: string;
    tokenUrl: string;
    refreshUrl?: string;
    scopes: Record<string, string>;
  };
};

export type SecuritySchemeEntry = {
  id: string;
  type: SecuritySchemeType | AsyncApiSecuritySchemeType;
  scheme?: string;
  bearerFormat?: string;
  description?: string | Node[] | Node;
  in?: SecuritySchemeIn | 'user' | 'password';
  paramName?: string;
  scopes?: string[];
  openIdConnectUrl?: string;
  deprecated?: boolean;
  oauth2MetadataUrl?: string;
  flows?: OAuthFlowsData;
};

export type GroupItem = {
  title: string;
  summary?: string;
  prefix?: Badge;
  badges?: Badge[];
  link: string;
  deprecated?: boolean;
  childTag?: boolean;
};

export type McpData = {
  tools?: McpTool[];
  resources?: McpResource[];
  prompts?: McpPrompt[];
};

export type ApiStore = {
  schemaStore: Record<string, SchemaEntry>;
  exampleStore: Record<string, ExampleEntry>;
  securitySchemeStore: Record<string, SecuritySchemeEntry>;
  graphqlMeta?: GraphqlStoreMeta;
  servers?: ServerData[];
  mcp?: McpData;
  /** From OpenAPI `info.x-logo`. Rendered by the standalone sidebar. */
  logo?: SidebarLogo;
  specType?: ApiSpecType;
  convertedFrom?: string;
  specVersion?: string;
  /** Errors `buildItems` reported and skipped; the client sends them to telemetry at mount. */
  buildErrors?: { id: string; name: string; message: string }[];
};
