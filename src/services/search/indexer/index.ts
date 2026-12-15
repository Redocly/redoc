import { hasRbacScope, rbacProp, readRbacScope } from '../../../adapters/rbac.js';

import type { OperationParameter } from '@redocly/theme/core/types';
import type {
  ApiItem,
  ApiStore,
  ExampleEntry,
  SchemaEntry,
  SecuritySchemeEntry,
} from '../../../types/store.js';
import type { GraphqlStoreMeta } from '../../../types/graphql-store.js';
import type { ContentNode } from '../../../types/content.js';
import type { SearchDocument } from '../types.js';
import type { DescriptionFormatter } from './context.js';
import type { ExtractContext } from './extractors/index.js';
import { addSchemaUse } from './extractors/context.js';
import type { SchemaFieldGroup, SchemaFieldRow } from './schema-walker.js';

import { nodeTypes, contentType, itemVariant } from '../../../types/common.js';
import { kindOfContent } from '../../../utils/routeKind.js';
import { extractFullText } from '../../../adapters/utils/markdoc.js';
import { toElementId } from '../../../utils/url.js';
import { deepLinkBuilder } from '../../../utils/deep-link.js';
import { formatEachStringOnce } from './context.js';
import { SchemaWalker, forEachSchemaRow, schemaRowParameter } from './schema-walker.js';
import { getParameterId } from './param.js';
import { extractText } from './text.js';
import {
  extractorsFor,
  extractCallback,
  extractChannelAddress,
  extractInfoMetadataRows,
  extractHeadingSections,
  extractMessageBindingFields,
  extractMcpFields,
  extractPanelRows,
  extractSecurityRows,
  extractServerFields,
  extractSchemaPageFields,
} from './extractors/index.js';

export type SearchIndexerOptions = {
  basePath: string;
  /**
   * Schema rows need `schemaStore` and `document`; example rows (the example selector labels)
   * need `exampleStore`; GraphQL operation arguments resolve through the root types
   * `graphqlMeta` names; security rows take the scheme details from `securitySchemeStore`.
   * Rows whose input is missing are skipped. Without a `document`, a field that references a
   * schema of the `schemaStore` still gets a row on the page of its schema, without its fields.
   */
  store?: Partial<
    Pick<ApiStore, 'schemaStore' | 'exampleStore' | 'graphqlMeta' | 'securitySchemeStore'>
  >;
  /** The bundled description. */
  document?: Record<string, unknown>;
  /** Called once per distinct description string for one indexer; its text is reused for that string. */
  formatDescription?: DescriptionFormatter;
};

export class ApiDocsSearchIndexer {
  #basePath: string;
  #schemaStore: Record<string, SchemaEntry> | undefined;
  #document: Record<string, unknown> | undefined;
  #formatDescription: DescriptionFormatter;
  #exampleStore: Record<string, ExampleEntry> | undefined;
  #graphqlMeta: GraphqlStoreMeta | undefined;
  #securitySchemeStore: Record<string, SecuritySchemeEntry> | undefined;
  #walker: SchemaWalker;

  constructor({ basePath, store, document, formatDescription }: SearchIndexerOptions) {
    this.#basePath = basePath;
    this.#schemaStore = store?.schemaStore;
    this.#document = document;
    this.#formatDescription = formatEachStringOnce(formatDescription ?? extractFullText);
    this.#exampleStore = store?.exampleStore;
    this.#graphqlMeta = store?.graphqlMeta;
    this.#securitySchemeStore = store?.securitySchemeStore;
    this.#walker = new SchemaWalker({
      schemaStore: this.#schemaStore,
      document,
      formatDescription: this.#formatDescription,
    });
  }

  /**
   * One document per overview, group and operation of the tree, depth first; its `path` holds
   * the labels of its ancestors, its `parameters` every row of the page. An item that fails to
   * index is logged and skipped.
   */
  *documents(items: readonly ApiItem[]): Generator<SearchDocument> {
    for (const document of this.sharedDocuments(items)) {
      const { schemaUses: _schemaUses, ...rest } = document;
      const parameters = documentParameters(document, this.groups);
      yield { ...rest, ...(parameters.length && { parameters }) };
    }
  }

  /**
   * The documents of `documents`, with the rows of schemas left in `groups`: `parameters` holds
   * the page's own rows and `schemaUses` the schemas whose rows the page shows.
   * {@link documentParameters} gives all rows of a document.
   */
  *sharedDocuments(items: readonly ApiItem[]): Generator<SearchDocument> {
    yield* this.#walk(items, []);
  }

  /** The schema field groups of the documents yielded so far, by id. */
  get groups(): readonly SchemaFieldGroup[] {
    return this.#walker.groups;
  }

  *#walk(items: readonly ApiItem[], ancestors: string[]): Generator<SearchDocument> {
    for (const item of items) {
      const doc = this.#toDocument(item, ancestors);
      if (doc) yield doc;
      if (item.items?.length) {
        // Nav children are typed as plain nav items; one without `content` yields no document.
        yield* this.#walk(
          item.items as ApiItem[],
          item.label ? [...ancestors, item.label] : ancestors,
        );
      }
    }
  }

  #toDocument(item: ApiItem, ancestors: string[]): SearchDocument | undefined {
    if (!item.link || !item.content) return undefined;

    try {
      switch (item.content.contentType) {
        case contentType.OVERVIEW:
          return this.#buildDocument(item, this.#basePath, ancestors);
        case contentType.GROUP:
        case contentType.ITEM:
          return this.#buildDocument(item, item.link, ancestors);
        default:
          return undefined;
      }
    } catch (e) {
      console.error(
        `Cannot add item to api-docs search indexer [${item.label}, ${item.link}]:`,
        (e as Error).message,
      );
      return undefined;
    }
  }

  #context(slug: string, isOverview: boolean): ExtractContext {
    return {
      slug,
      link: deepLinkBuilder(slug),
      scope: {},
      paramsMap: {},
      schemaUses: [],
      walker: this.#walker,
      formatDescription: this.#formatDescription,
      hasSchemas: !!this.#schemaStore && !!this.#document,
      exampleStore: this.#exampleStore,
      schemaStore: this.#schemaStore,
      graphqlMeta: this.#graphqlMeta,
      securitySchemeStore: this.#securitySchemeStore,
      isOverview,
    };
  }

  #buildDocument(item: ApiItem, url: string, ancestors: string[]): SearchDocument | undefined {
    if (!item.content) return undefined;

    const slug = toElementId(url, this.#basePath) ?? '';

    const children = item.content.children;
    const ctx = this.#context(slug, item.content.contentType === contentType.OVERVIEW);
    let text = extractText(children);
    const parameters = this.#extractParameters(children, ctx);
    const schemaUses = ctx.schemaUses;

    const schemaName = item.content.meta?.name;
    const isSchemaDefinition =
      item.content.itemVariant === itemVariant.SCHEMA && typeof schemaName === 'string';
    if (isSchemaDefinition) {
      const page = extractSchemaPageFields(schemaName, this.#schemaStore, ctx);
      addSchemaUse(ctx, page.use);
      if (page.description && !text.includes(page.description)) {
        text = [text, page.description].filter(Boolean).join(' ');
      }
    }

    const mcp = extractMcpFields(item, this.#document, ctx);
    if (mcp) {
      for (const use of mcp.uses) addSchemaUse(ctx, use);
      text = [text, mcp.text].filter(Boolean).join(' ');
    }

    const itemData = item as { [key: string]: unknown };
    const httpPath =
      'httpPath' in item && item.httpPath ? item.httpPath : extractChannelAddress(children);

    const doc: SearchDocument = {
      id: url,
      url,
      title: item.label ?? '',
      text,
      path: ancestors,
      kind: kindOfContent(item.content),
      deprecated: item.content.meta?.deprecated,
      ...('httpVerb' in item && item.httpVerb ? { httpMethod: item.httpVerb } : {}),
      ...(item.httpVerbLabel ? { httpMethodLabel: item.httpVerbLabel } : {}),
      ...(httpPath ? { httpPath: httpPath as string } : {}),
      ...('badges' in item && Array.isArray(item.badges) && item.badges.length
        ? { badges: item.badges }
        : {}),
      ...('isAdditionalOperation' in item && item.isAdditionalOperation
        ? { isAdditionalOperation: true }
        : {}),
      ...(isSchemaDefinition ? { isSchemaDefinition: true } : {}),
      ...rbacProp(readRbacScope(itemData)),
      ...(parameters.length && { parameters }),
      ...(schemaUses.length && { schemaUses }),
    };

    return doc;
  }

  #extractParameters(children: ContentNode[], ctx: ExtractContext): OperationParameter[] {
    const visit = (nodes: ContentNode[], scoped: ExtractContext): void => {
      for (const node of nodes) {
        if (node.nodeType === nodeTypes.ITEM) {
          const itemNode = node;
          if (hasRbacScope(itemNode)) continue;
          if (itemNode.variant === 'callback' && itemNode.callback) {
            extractCallback(itemNode.callback, scoped, visit);
            continue;
          }
          for (const extractor of extractorsFor(itemNode)) extractor.extract(itemNode, scoped);
        } else if (node.nodeType === nodeTypes.MARKDOC) {
          extractHeadingSections(node.content, scoped);
        } else if (
          node.nodeType === nodeTypes.SECURITY ||
          node.nodeType === nodeTypes.SECURITY_REFS
        ) {
          extractSecurityRows(node, scoped);
        } else if (node.nodeType === nodeTypes.INFO_METADATA) {
          extractInfoMetadataRows(node, scoped);
        } else if (node.nodeType === nodeTypes.CONTAINER) {
          const container = node;
          if (hasRbacScope(container)) continue;
          extractMessageBindingFields(container, scoped);
          visit(container.children, scoped);
          // Panel rows go after the field rows: engines that pick the first matching row prefer fields.
          extractServerFields(container, scoped);
          extractPanelRows(container, scoped);
        } else if (node.nodeType === nodeTypes.OVERVIEW_SECTION_WRAPPER) {
          visit(node.children, scoped);
        }
      }
    };

    visit(children, ctx);
    return Object.values(ctx.paramsMap);
  }
}

/**
 * Every row of a shared document in page order: its own rows, with the rows of each schema it
 * uses at the use's position. A row whose name, description, place, path and values another row
 * already has is left out. With `only`, a schema row is kept when `only.row` accepts it, and the
 * walk skips the groups `only.enter` rejects.
 */
export function documentParameters(
  document: SearchDocument,
  groups: readonly SchemaFieldGroup[],
  only?: { row: (row: SchemaFieldRow) => boolean; enter: (group: number) => boolean },
): OperationParameter[] {
  const own = document.parameters ?? [];
  const uses = document.schemaUses ?? [];
  if (!uses.length) return own;
  const rows: OperationParameter[] = [];
  const ids = new Set<string>();
  let next = 0;
  for (const use of uses) {
    for (; next < use.at && next < own.length; next++) rows.push(own[next]);
    const visit = (row: SchemaFieldRow, path: string[], linkPath: string): void => {
      if (only && !only.row(row)) return;
      const parameter = schemaRowParameter(row, use, path, linkPath);
      const id = getParameterId(parameter, use.scope.callbackId, use.scope.messageKey);
      if (ids.has(id)) return;
      ids.add(id);
      rows.push(parameter);
    };
    forEachSchemaRow(groups, use, visit, only?.enter);
  }
  for (; next < own.length; next++) rows.push(own[next]);
  return rows;
}
