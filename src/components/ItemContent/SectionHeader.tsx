import { useContext } from 'react';
import { useAtomValue } from 'jotai';
import { styled } from 'styled-components';

import type { ReactElement } from 'react';

import { DeepLinkAnchor, deepLinkHoverReveal } from '../common/DeepLinkAnchor.js';
import { ExpandAllButton } from '../common/ExpandAllButton.js';
import { useHeaderExpandableKeys, useHeaderHasRenderedCollapsibles } from '../Header/hooks.js';
import { ItemIdContext, useCallbackScope } from '../../hooks/useDeepLinkSection.js';
import { useHeadingTag } from '../../hooks/useHeadingTag.js';
import { getDeepLinkId } from '../../utils/deep-link.js';
import { specTypeAtom } from '../../jotai/store.js';
import { apiSpecType } from '../../types/common.js';

interface SectionHeaderProps {
  label: string;
  deepLink: string;
  suffix: string;
  level?: number;
}

export function SectionHeader({
  label,
  deepLink,
  suffix,
  level,
}: SectionHeaderProps): ReactElement {
  const itemId = useContext(ItemIdContext);
  const specType = useAtomValue(specTypeAtom);
  const callbackScope = useCallbackScope();
  const expandableKeys = useHeaderExpandableKeys(suffix);
  const hasRenderedCollapsibles = useHeaderHasRenderedCollapsibles(suffix);
  const defaultLevel = specType === apiSpecType.GRAPHQL ? 4 : callbackScope ? 6 : 5;
  const headingTag = useHeadingTag(level ?? defaultLevel);

  return (
    <SectionLabelWrapper id={getDeepLinkId(deepLink)}>
      {deepLink && <DeepLinkAnchor to={deepLink} label={`link to ${label}`} />}
      <SectionLabel as={headingTag}>{label}</SectionLabel>
      {expandableKeys.length > 0 && hasRenderedCollapsibles && itemId && (
        <ExpandAllButton itemId={itemId} deepLinkKeys={expandableKeys} />
      )}
    </SectionLabelWrapper>
  );
}

const SectionLabelWrapper = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  margin-top: var(--spacing-xs);
  ${deepLinkHoverReveal}
`;

const SectionLabel = styled.h5`
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-semibold);
  line-height: var(--line-height-lg);
  color: var(--text-color-primary);
  margin: 0 0 var(--spacing-xxs);
  padding: 0;
`;
