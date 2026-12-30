import type { ApiItem, ApiItemContent } from '../../../../types/store.js';
import type { ContentNode } from '../../../../types/content.js';
import type { GraphqlBuildContext as BuildContext } from '../../../../types/graphql.js';

import { contentType } from '../../../../types/common.js';
import { extractContentUntilFirstHeading } from '../../../utils/markdoc.js';
import { buildOverviewContent } from './content.js';
import { emptyContent } from '../../../helpers.js';

export function buildOverviewItem(context: BuildContext, sectionChildren: ContentNode[]): ApiItem {
  const { info } = context.options;

  return {
    type: 'link',
    label: info?.title || 'Overview',
    labelTranslationKey: info?.title ? undefined : 'graphql.info.title',
    link: context.basePath,
    routeSlug: context.basePath,
    content: context.processContent ? overviewContent(context, sectionChildren) : null,
  };
}

function overviewContent(context: BuildContext, sectionChildren: ContentNode[]): ApiItemContent {
  if (context.options.hideInfoSection) return emptyContent(contentType.OVERVIEW);

  const markdoc = extractContentUntilFirstHeading(
    context.options.info?.description || '',
    context.options,
  );
  return buildOverviewContent({
    options: context.options,
    markdoc: markdoc?.length ? markdoc : undefined,
    sectionChildren,
  });
}
