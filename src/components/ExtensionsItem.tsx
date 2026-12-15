import { memo } from 'react';
import { styled } from 'styled-components';

import type { ReactElement } from 'react';
import type { ExtensionsNode } from '../types/content.js';

import { useSpecTranslate } from '../hooks/useTranslate.js';
import { VendorExtensions } from './common/VendorExtensions.js';

function ExtensionsItemComponent({ node }: { node: ExtensionsNode }): ReactElement | null {
  const translate = useSpecTranslate();
  if (Object.keys(node.extensions).length === 0) return null;

  return (
    <div>
      <ExtensionsLabel>{translate('extensions', 'Extensions')}</ExtensionsLabel>
      <VendorExtensions extensions={node.extensions} />
    </div>
  );
}

export const ExtensionsItem = memo(ExtensionsItemComponent);

const ExtensionsLabel = styled.div`
  margin-bottom: var(--spacing-xxs);
  font-size: var(--font-size-lg);
  line-height: var(--line-height-lg);
  font-weight: var(--font-weight-semibold);
  color: var(--text-color-primary);
`;
