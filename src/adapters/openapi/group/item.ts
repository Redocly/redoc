import { type RbacScope, readRbacScope, rbacProp } from '../../rbac.js';
import type { ApiItem, BreadcrumbItem, GroupItem } from '../../../types/store.js';
import type { OpenAPIDefinition, TagData } from '../../../types/openapi.js';

import {
  DEFAULT_WEBHOOKS_TAG_NAME,
  GROUP_DEPTH,
  MAX_NESTING_TAGS_LEVEL,
} from '../../../constants/openapi.js';
import { toRelativePath } from '../../../utils/url.js';
import { createUniqueSlugger, type UniqueSlugger } from '../../../utils/unique-slugger.js';
import { extractMarkdownSections, buildMarkdownSectionItem } from '../../utils/markdoc.js';
import { buildGroupContent } from './content.js';
import { addOperationItems } from '../items/operation/item.js';
import { addSchemaDefinitionItems } from '../items/schema/item.js';
import { addMcpItems, type McpGroupItems } from '../items/mcp/item.js';
import { openApiContext } from '../buildContext.js';
import { documentTags } from '../build/context.js';
import { isNonNavTag } from '../utils/helpers.js';
import { isRecord } from '../../../utils/is-record.js';

export function addTagItems(document: OpenAPIDefinition, result: ApiItem[]): void {
  const context = openApiContext.get();
  const childTagNames = getChildTagNames(context.tagsMap);
  const { menuOrder, urlOrder } = getTagOrder(document);
  const xTagGroups = document['x-tagGroups'];

  const hasNestedTags = childTagNames.size > 0;

  if (hasNestedTags) {
    processRootTags(menuOrder, childTagNames, result, urlOrder);
  } else if (xTagGroups?.length) {
    processTagGroups(xTagGroups, result);
  } else {
    processRootTags(menuOrder, childTagNames, result, urlOrder);
  }
}

export function processTagGroups(
  xTagGroups: Array<{ name: string; tags: string[] }>,
  result: ApiItem[],
): void {
  const context = openApiContext.get();
  const slugger = createUniqueSlugger(context.tagsMap.keys());

  for (const group of xTagGroups) {
    if (!isRecord(group)) continue;
    result.push({
      type: 'separator',
      label: group.name,
      ...rbacProp(readRbacScope(group)),
      content: null,
    });

    for (const tagName of Array.isArray(group.tags) ? group.tags : []) {
      const tagData = context.tagsMap.get(tagName);
      if (tagData) {
        addSingleTagItem(tagName, tagData, result, [], slugger, undefined, readRbacScope(group));
      }
    }
  }
}

/**
 * Adds the root tags to `result` in `tagOrder`. When two tags slugify alike, the one earlier in
 * `urlOrder` keeps the plain slug.
 */
export function processRootTags(
  tagOrder: string[],
  childTagNames: Set<string>,
  result: ApiItem[],
  urlOrder: string[] = tagOrder,
): void {
  const context = openApiContext.get();
  const processedTags = new Set<string>();
  const slugger = createUniqueSlugger(context.tagsMap.keys());

  for (const tagName of urlOrder) {
    const tagData = context.tagsMap.get(tagName);
    if (tagData && !childTagNames.has(tagName) && !isNonNavTag(tagData.tag)) {
      slugger(tagName, context.basePath);
    }
  }

  for (const tagName of tagOrder) {
    if (!childTagNames.has(tagName)) {
      const tagData = context.tagsMap.get(tagName);
      if (tagData) {
        addTagWithChildren(tagName, tagData, result, processedTags, slugger);
      }
    }
  }
}

function getChildTagNames(tagsMap: Map<string, TagData>): Set<string> {
  const childNames = new Set<string>();
  for (const tagData of tagsMap.values()) {
    const { tag } = tagData;
    if (tag.parent && !isNonNavTag(tag)) {
      childNames.add(tag.name);
    }
  }
  return childNames;
}

interface TagOrder {
  menuOrder: string[];
  urlOrder: string[];
}

function getTagOrder(document: OpenAPIDefinition): TagOrder {
  const context = openApiContext.get();
  const declaredTags = documentTags(document).map((t) => t.name);
  const schemaTag = context.options.schemaDefinitionsTagName;
  const result = [...declaredTags];

  for (const tagName of context.collectedTagOrder) {
    if (!result.includes(tagName)) {
      result.push(tagName);
    }
  }

  if (!result.includes(DEFAULT_WEBHOOKS_TAG_NAME)) {
    result.push(DEFAULT_WEBHOOKS_TAG_NAME);
  }

  if (schemaTag && !result.includes(schemaTag)) {
    result.push(schemaTag);
  }

  const urlOrder = [...declaredTags, DEFAULT_WEBHOOKS_TAG_NAME, ...(schemaTag ? [schemaTag] : [])];
  return { menuOrder: result, urlOrder };
}

function addTagWithChildren(
  tagName: string,
  tagData: TagData,
  result: ApiItem[],
  processedTags: Set<string>,
  slugger: UniqueSlugger,
  depth: number = GROUP_DEPTH,
  parentSlug?: string,
  parentRbac?: RbacScope,
): void {
  const context = openApiContext.get();
  if (processedTags.has(tagName)) return;
  if (isNonNavTag(tagData.tag)) return;
  if (depth > MAX_NESTING_TAGS_LEVEL) {
    console.warn('Tags exceed the maximum nesting level.');
    return;
  }
  processedTags.add(tagName);

  const tagSlug = slugger(tagName, parentSlug ?? context.basePath);
  const effectiveTagRbac = readRbacScope(tagData.tag) ?? parentRbac;

  const childItems: ApiItem[] = [];
  for (const childName of tagData.children) {
    const childData = context.tagsMap.get(childName);
    if (childData) {
      addTagWithChildren(
        childName,
        childData,
        childItems,
        processedTags,
        slugger,
        depth + 1,
        tagSlug,
        effectiveTagRbac,
      );
    }
  }

  addSingleTagItem(tagName, tagData, result, childItems, slugger, tagSlug, parentRbac);
}

function computeBreadcrumbs(tagName: string): BreadcrumbItem[] {
  const context = openApiContext.get();
  const crumbs: BreadcrumbItem[] = [];
  let currentTag = context.tagsMap.get(tagName)?.tag;

  while (currentTag?.parent) {
    const parentData = context.tagsMap.get(currentTag.parent);
    if (!parentData) break;
    crumbs.unshift({
      label: parentData.tag.summary || parentData.tag['x-displayName'] || parentData.tag.name,
    });
    currentTag = parentData.tag;
  }

  return crumbs;
}

function addSingleTagItem(
  tagName: string,
  tagData: TagData,
  result: ApiItem[],
  childItems: ApiItem[],
  slugger: UniqueSlugger,
  tagSlug?: string,
  parentRbac?: RbacScope,
): void {
  const context = openApiContext.get();
  const { tag, operations, description } = tagData;
  const effectiveTagRbac = readRbacScope(tag) ?? parentRbac;

  if (tagName === '') {
    addOperationItems({ operations, result });
    return;
  }

  if (!tagSlug) {
    tagSlug = slugger(tagName, context.basePath);
  }
  const displayName = tag.summary || tag['x-displayName'] || tagName;
  const tagItems: ApiItem[] = [];

  const schemasGroupItems: GroupItem[] = [];
  addSchemaDefinitionItems({
    tagName,
    tagSlug,
    result: tagItems,
    groupItems: schemasGroupItems,
  });

  const mcpGroupItems: McpGroupItems = { tools: [], resources: [], prompts: [] };
  addMcpItems({ tagName, tagSlug, result: tagItems, groupItems: mcpGroupItems });

  if (description) {
    const operationId = toRelativePath(tagSlug, context.basePath);
    for (const section of extractMarkdownSections(
      description,
      context.options,
      operationId,
      !!tagName,
    )) {
      tagItems.push(
        buildMarkdownSectionItem({
          heading: section,
          basePath: context.basePath,
          withContent: context.processContent,
          rbac: effectiveTagRbac,
        }),
      );
    }
  }

  addOperationItems({
    operations,
    result: tagItems,
    basePath: tagSlug,
    parentRbac: effectiveTagRbac,
  });

  tagItems.push(...childItems);

  if (tagName === DEFAULT_WEBHOOKS_TAG_NAME && tagItems.length === 0) {
    return;
  }

  const breadcrumbs = computeBreadcrumbs(tagName);

  const childTagInfo = tagData.children.map((childName) => {
    const childData = context.tagsMap.get(childName);
    const childTag = childData?.tag;
    return {
      displayName: childTag?.summary || childTag?.['x-displayName'] || childName,
      summary: childTag?.summary,
      slug: slugger(childName, tagSlug),
    };
  });

  result.push({
    type: 'group',
    label: displayName,
    link: tagSlug,
    routeSlug: tagSlug,
    items: tagItems,
    ...rbacProp(effectiveTagRbac),
    content: context.processContent
      ? buildGroupContent({
          tag,
          tagName,
          headerLabel: displayName,
          description,
          operations,
          schemasItems: schemasGroupItems.length > 0 ? schemasGroupItems : undefined,
          mcpItems: mcpGroupItems,
          tagSlug: tagSlug,
          basePath: context.basePath,
          breadcrumbs: breadcrumbs.length > 0 ? breadcrumbs : undefined,
          childTags: childTagInfo.length > 0 ? childTagInfo : undefined,
          markdownOptions: context.options,
        })
      : null,
  });
}
