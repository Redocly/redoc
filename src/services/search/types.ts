import type {
  OperationParameter,
  ParameterHighlight as ThemeParameterHighlight,
} from '@redocly/theme/core/types';
import type { ItemBadge } from '@redocly/config';
import type { RouteKind } from '../../utils/routeKind.js';
import type { SchemaFieldUse } from './indexer/schema-walker.js';

export type ParameterHighlight = ThemeParameterHighlight & {
  enum?: string;
  example?: string;
};

export type SearchDocument = {
  id: string;
  url: string;
  title: string | string[];
  text: string | string[];
  path?: string[];
  httpMethod?: string;
  /** The text the method tag shows in place of `httpMethod`, as the sidebar does. */
  httpMethodLabel?: string;
  httpPath?: string | string[];
  isAdditionalOperation?: boolean;
  isSchemaDefinition?: boolean;
  deprecated?: boolean;
  security?: string[];
  parameters?: OperationParameter[];
  /** In a shared document: the schemas whose rows the page shows, see `ApiDocsSearchIndexer.sharedDocuments`. */
  schemaUses?: SchemaFieldUse[];
  badges?: ItemBadge[];
  kind?: RouteKind;
};

export type SearchItemData = {
  document: SearchDocument;
  highlight: Record<string, string> & { parameters?: ParameterHighlight[]; path?: string[] };
};

export type { OperationParameter } from '@redocly/theme/core/types';
