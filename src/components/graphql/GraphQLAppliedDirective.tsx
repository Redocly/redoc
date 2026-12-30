import { useAtomValue } from 'jotai';
import { styled } from 'styled-components';
import { Link } from 'react-router';

import type { ReactElement } from 'react';
import type { GraphqlAppliedDirective } from '../../types/graphql-store.js';

import { graphqlTypeSlugMapAtom } from '../../jotai/graphql.js';
import { useNavigationUrlNormalizer } from '../../hooks/useNormalizeUrl.js';
import { PanelAnnotation } from './styled.js';

export function GraphQLAppliedDirective({
  directive,
}: {
  directive: GraphqlAppliedDirective;
}): ReactElement {
  const slugMap = useAtomValue(graphqlTypeSlugMapAtom);
  const normalizeUrl = useNavigationUrlNormalizer();
  const label = `@${directive.name}`;
  const directiveSlug = slugMap[label];

  return (
    <PanelAnnotation>
      <DirectiveName>
        {directiveSlug ? <Link to={normalizeUrl(directiveSlug)}>{label}</Link> : label}
      </DirectiveName>{' '}
      <DirectiveArgs>{directive.argsDisplay}</DirectiveArgs>
    </PanelAnnotation>
  );
}

const DirectiveName = styled.span.attrs({ translate: 'no' })`
  color: var(--text-color-primary);
  font-weight: var(--font-weight-semibold);

  a {
    color: inherit;
    text-decoration: none;

    &:hover {
      text-decoration: underline;
      text-underline-offset: 4px;
    }
  }
`;

const DirectiveArgs = styled.span.attrs({ translate: 'no' })`
  color: var(--text-color-description, var(--text-color-secondary));
`;
