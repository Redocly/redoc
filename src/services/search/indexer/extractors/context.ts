import type { OperationParameter } from '@redocly/theme/core/types';
import type { Node } from '@redocly/markdoc';
import type { ItemContentNode } from '../../../../types/content.js';
import type { ExampleEntry, SchemaEntry, SecuritySchemeEntry } from '../../../../types/store.js';
import type { GraphqlStoreMeta } from '../../../../types/graphql-store.js';
import type { SchemaFieldUse, SchemaWalker } from '../schema-walker.js';
import type { DescriptionFormatter, WalkScope } from '../context.js';
import type { DeepLinkBuilder } from '../../../../utils/deep-link.js';

import { getParameterId } from '../param.js';

export type ExtractContext = {
  slug: string;
  /** Field deep links of the page; built from `slug`. */
  link: DeepLinkBuilder;
  scope: WalkScope;
  paramsMap: Record<string, OperationParameter>;
  /** The schemas the page's rows use, each placed after the rows that come before it. */
  schemaUses: SchemaFieldUse[];
  walker: SchemaWalker;
  formatDescription: DescriptionFormatter;
  hasSchemas: boolean;
  exampleStore?: Record<string, ExampleEntry>;
  /** GraphQL field and argument rows are read from it; without it those nodes index nothing. */
  schemaStore?: Record<string, SchemaEntry>;
  /** Names the GraphQL root types, which operation argument rows need. */
  graphqlMeta?: GraphqlStoreMeta;
  /** Security rows read the scheme details from it; without it they hold the name and scopes. */
  securitySchemeStore?: Record<string, SecuritySchemeEntry>;
  /** True on the API overview page; parts that should lead there only are gated on it. */
  isOverview: boolean;
};

export type Extractor = {
  matches(node: ItemContentNode): boolean;
  extract(node: ItemContentNode, ctx: ExtractContext): void;
};

export function addRow(ctx: ExtractContext, param: OperationParameter): void {
  ctx.paramsMap[getParameterId(param, ctx.scope.callbackId)] = param;
}

/** Places the rows of `use` after the rows the page has so far; a schema without a store entry adds nothing. */
export function addSchemaUse(
  ctx: ExtractContext,
  use: Omit<SchemaFieldUse, 'at'> | undefined,
): void {
  if (use) ctx.schemaUses.push({ ...use, at: Object.keys(ctx.paramsMap).length });
}

export function describe(ctx: ExtractContext, desc: string | Node | Node[] | undefined): string {
  return desc ? ctx.formatDescription(desc) : '';
}

export function withScope(ctx: ExtractContext, scope: Partial<WalkScope>): ExtractContext {
  return { ...ctx, scope: { ...ctx.scope, ...scope } };
}
