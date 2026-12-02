import type { Node } from '@redocly/markdoc';
import type {
  ApiItemContent,
  ContainerNode,
  ContentNode,
  OverviewSectionWrapperNode,
  PanelNode,
} from '../../../../types/content.js';
import type { ApiDocsOptions } from '../../../../types/options.js';

import { contentType, nodeTypes } from '../../../../types/common.js';
import { buildDownloadPanelContent } from '../../panels/download.js';
import { buildOverviewPanelContent } from '../../panels/overview.js';
import { buildGraphqlConfigMetadataRows } from '../../utils/configMetadataRows.js';
import { buildServersPanelContent } from '../../../openapi/panels/servers.js';

type OverviewOptions = {
  options: ApiDocsOptions;
  markdoc?: string | Node[];
  sectionChildren: ContentNode[];
};

export function buildOverviewContent(overviewOptions: OverviewOptions): ApiItemContent {
  const {
    options: { info, downloadUrls, hideDownloadButtons, metadata },
    markdoc,
    sectionChildren,
  } = overviewOptions;

  const panels: PanelNode[] = [];

  const downloadPanel = hideDownloadButtons ? null : buildDownloadPanelContent(downloadUrls ?? []);

  if (downloadPanel) {
    panels.push(downloadPanel);
  }

  const overviewPanel = buildOverviewPanelContent(info);

  if (overviewPanel) {
    panels.push(overviewPanel);
  }

  const serversPanel = buildServersPanelContent(overviewOptions.options.servers ?? []);
  if (serversPanel) {
    panels.push(serversPanel);
  }

  const overviewTitle = info?.title ?? 'Overview';

  const overviewSection: OverviewSectionWrapperNode = {
    nodeType: nodeTypes.OVERVIEW_SECTION_WRAPPER,
    children: [
      {
        nodeType: nodeTypes.HEADER,
        level: 1,
        showPageActions: true,
        label: info?.version ? `${overviewTitle} (${info.version})` : overviewTitle,
        labelTranslationKey: info?.title || info?.version ? undefined : 'overview',
      },
    ],
    sectionId: '/',
  };

  if (markdoc?.length) {
    overviewSection.children.push({
      nodeType: nodeTypes.OVERVIEW_SECTION_WRAPPER,
      children: [{ nodeType: nodeTypes.MARKDOC, content: markdoc }],
      sectionId: '/',
    });
  }

  const configMetadataRows = buildGraphqlConfigMetadataRows(metadata);
  if (configMetadataRows.length > 0) {
    overviewSection.children.push({
      nodeType: nodeTypes.INFO_METADATA,
      rows: configMetadataRows,
    });
  }

  const containerNode: ContainerNode = {
    nodeType: nodeTypes.CONTAINER,
    panels,
    children: [overviewSection, ...sectionChildren],
  };

  return {
    contentType: contentType.OVERVIEW,
    children: [containerNode],
  };
}
