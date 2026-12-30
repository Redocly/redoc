import { memo } from 'react';
import { useAtomValue } from 'jotai';
import { styled } from 'styled-components';

import { graphqlTypeDataAtom } from '../../jotai/graphql.js';
import { useSpecTranslate } from '../../hooks/useTranslate.js';
import { DeprecatedBadge } from '../Schema/styled.js';
import { SchemaItemWrapper, Value, PanelAnnotation } from './styled.js';
import { DeprecationReason } from './DeprecationReason.js';
import { renderDescription } from './renderDescription.js';

interface Props {
  name: string;
}

function GraphQLEnumEmbeddedComponent({ name }: Props) {
  const typeData = useAtomValue(graphqlTypeDataAtom(name));
  const translate = useSpecTranslate();
  const values = typeData?.variant === 'enum' ? (typeData.enumValues ?? []) : [];

  if (values.length === 0) return null;

  return (
    <>
      {values.map((value) => (
        <SchemaItemWrapper key={value.name}>
          <ValueRow>
            <StyledValue translate="no">{value.name}</StyledValue>
            {value.deprecationReason && (
              <DeprecatedBadge>{translate('badges.deprecated', 'deprecated')}</DeprecatedBadge>
            )}
          </ValueRow>
          {value.description && (
            <PanelAnnotation>{renderDescription(value.description)}</PanelAnnotation>
          )}
          {value.deprecationReason && <DeprecationReason reason={value.deprecationReason} />}
        </SchemaItemWrapper>
      ))}
    </>
  );
}

export const GraphQLEnumEmbedded = memo<Props>(GraphQLEnumEmbeddedComponent);

const ValueRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--spacing-xxs, 4px);
`;

const StyledValue = styled(Value)`
  color: var(--text-color-primary);
`;
