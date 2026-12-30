import type { ApiItem, ApiItemContent } from '../../../../types/store.js';
import type { OpenAPIDefinition } from '../../../../types/openapi.js';

import { contentType } from '../../../../types/common.js';
import {
  extractContentUntilFirstHeading,
  collectMarkdownSections,
} from '../../../utils/markdoc.js';
import { buildOverviewContent } from './content.js';
import { emptyContent } from '../../../helpers.js';
import { openApiContext } from '../../buildContext.js';
import { asString } from '../../../../utils/string.js';

export function buildOverviewItems(document: OpenAPIDefinition): ApiItem[] {
  const context = openApiContext.get();
  const { basePath } = context;

  let title = asString(document.info?.title);

  if (context.options.hideInfoSection) {
    return [overviewItem(title, basePath, emptyContent(contentType.OVERVIEW))];
  }

  const description = extractContentUntilFirstHeading(document.info?.description, context.options);
  const { sectionItems, sectionChildren } = collectMarkdownSections(
    document.info?.description,
    basePath,
    context.options,
  );

  const overviewContent = buildOverviewContent({
    document,
    description,
    sectionChildren,
    options: context.options,
  });

  return [overviewItem(title, basePath, overviewContent), ...sectionItems];
}

function overviewItem(
  title: string | undefined,
  basePath: string,
  content: ApiItemContent,
): ApiItem {
  return {
    type: 'link',
    label: title || 'Overview',
    labelTranslationKey: title ? undefined : 'openapi.info.title',
    link: basePath,
    routeSlug: basePath,
    content,
  };
}
