import type { ReactElement } from 'react';
import type { GraphqlDescription } from '../../types/graphql-store.js';

import { Admonition } from '@redocly/theme/components/Admonition/Admonition';

import { useSpecTranslate } from '../../hooks/useTranslate.js';
import { Markdown } from '../common/Markdown.js';

export function DeprecationReason({ reason }: { reason: GraphqlDescription }): ReactElement {
  const translate = useSpecTranslate();

  return (
    <Admonition type="warning" name={translate('deprecationReason', 'Deprecation reason')}>
      <Markdown source={reason} />
    </Admonition>
  );
}
