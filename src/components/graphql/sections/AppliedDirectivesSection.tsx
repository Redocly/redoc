import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { ItemContentNode } from '../../../types/content.js';

import { graphqlOperationAtom, graphqlOperationKey } from '../../../jotai/graphql.js';
import { GraphQLAppliedDirective } from '../GraphQLAppliedDirective.js';
import { SchemaItemWrapper } from '../styled.js';

export function AppliedDirectivesSection({ node }: { node: ItemContentNode }): ReactElement {
  const operationField = useAtomValue(
    graphqlOperationAtom(graphqlOperationKey(node.graphqlOperationType, node.graphqlFieldName)),
  );

  return (
    <>
      {operationField?.directives?.map((directive, index) => (
        <SchemaItemWrapper key={index}>
          <GraphQLAppliedDirective directive={directive} />
        </SchemaItemWrapper>
      ))}
    </>
  );
}
