import { createElement, memo, useContext } from 'react';
import { styled } from 'styled-components';
import { useAtomValue } from 'jotai';

import type { JSX, PropsWithChildren } from 'react';

import { concatClassNames } from '@redocly/theme/core/utils/class-names';
import { HEADING_ANCHOR_CLASS } from '@redocly/theme/core/constants/heading';
import { MARKDOWN_CLASS_NAME } from '@redocly/theme/core/constants/markdown';

import { DeepLinkAnchor, deepLinkHoverReveal } from '../common/DeepLinkAnchor.js';
import { joinWithSeparator } from '../../utils/url.js';
import { routingBasePathAtom } from '../../jotai/store.js';
import { routeIndexAtom } from '../../jotai/routes.js';
import { resolveRouteByPathname } from '../../utils/routing.js';
import { ItemIdContext } from '../../hooks/useDeepLinkSection.js';
import { useNavigationUrlNormalizer } from '../../hooks/useNormalizeUrl.js';

function HeadingComponent({
  level,
  id,
  children,
  deepLinkHash,
  'data-source': dataSource,
  'data-hash': dataHash,
  className,
}: PropsWithChildren<{
  level: number;
  id?: string;
  deepLinkHash?: string;
  'data-source'?: string;
  'data-hash'?: string;
  className?: string;
}>): JSX.Element {
  const routingBasePath = useAtomValue(routingBasePathAtom);
  const normalizeUrl = useNavigationUrlNormalizer();
  const routeIndex = useAtomValue(routeIndexAtom);
  const itemPath = useContext(ItemIdContext);
  const headingId = id?.toLowerCase();
  const route = normalizeUrl(joinWithSeparator(routingBasePath, deepLinkHash ?? headingId));
  const isRoute = Boolean(deepLinkHash) || resolveRouteByPathname(routeIndex, route) !== undefined;
  const pagePath =
    itemPath && resolveRouteByPathname(routeIndex, itemPath) ? normalizeUrl(itemPath) : '';
  return createElement(
    `h${level}`,
    {
      id: headingId,
      className: concatClassNames(HEADING_ANCHOR_CLASS, MARKDOWN_CLASS_NAME, className),
      'data-component-name': 'Markdoc/Heading/Heading',
      'data-source': dataSource,
      'data-hash': dataHash,
    },
    <HeadingContentWrapper>
      {headingId && (
        <DeepLinkAnchor to={isRoute ? route : `${pagePath}#${headingId}`} label={`link to ${id}`} />
      )}
      <span>{children}</span>
    </HeadingContentWrapper>,
  );
}

const HeadingContentWrapper = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  ${deepLinkHoverReveal}
`;

export const Heading = memo(HeadingComponent);
