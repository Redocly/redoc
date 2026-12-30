import { memo, useMemo, useRef } from 'react';
import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { GraphqlRequiresScopes, GraphqlStoreFieldData } from '../../types/graphql-store.js';

import {
  FieldWrapper,
  FieldNameBox,
  FieldName,
  ExpandableFieldBody,
  PanelAnnotation,
  InlineCode,
} from './styled.js';
import { ViewNested } from './ViewNested.js';
import { LazyMount } from '../common/LazyMount.js';
import { GraphQLTypeViewByName } from './GraphQLTypeView.js';
import { GraphQLReturnTypeDetails } from './GraphQLReturnTypeDetails.js';
import { GraphQLAppliedDirective } from './GraphQLAppliedDirective.js';
import { GraphQLArgumentsSection } from './GraphQLArgumentsSection.js';
import { RequiresScopesButton } from './RequiresScopesButton.js';
import { renderDescription } from './renderDescription.js';
import { DeprecationReason } from './DeprecationReason.js';
import { DeepLinkAnchor } from '../common/DeepLinkAnchor.js';
import {
  buildGraphqlSuffix,
  getDeepLinkId,
  isGraphqlDeepLinkAncestor,
} from '../../utils/deep-link.js';
import { useDeepLinkUrl } from '../../hooks/useDeepLinkSection.js';
import { useCollapsibleState } from '../../hooks/useExpandableSection.js';
import { useSpecTranslate } from '../../hooks/useTranslate.js';
import { useSchemaFieldTelemetry } from '../../telemetry/index.js';
import { globalOptionsAtom } from '../../jotai/store.js';
import { graphqlTypeLookupAtom } from '../../jotai/graphql.js';
import { mergeRequiresScopes } from '../../utils/graphql-scopes.js';
import {
  countNamedTypeFields,
  isGraphqlFieldExpandable,
} from '../../utils/graphql-type-expansion.js';
import { isWithinExpansionLevel } from '../../utils/expansion.js';
import { useUrlHash } from '../../hooks/useUrlHash.js';

const ESTIMATED_FIELD_ROW_HEIGHT = 72;

interface GraphQLFieldViewProps {
  field: GraphqlStoreFieldData;
  contrast?: boolean;
  isArgument?: boolean;
  fieldExpandLevel: number;
  parentTypeName?: string;
  parentRequiresScopes?: GraphqlRequiresScopes | null;
  sectionKey?: string;
}

function GraphQLFieldViewComponent({
  field,
  contrast,
  isArgument,
  fieldExpandLevel: treeDepth,
  parentTypeName,
  parentRequiresScopes,
  sectionKey,
}: GraphQLFieldViewProps): ReactElement {
  const { fieldExpandLevel: maxExpandDepth, schemasExpansionLevel } =
    useAtomValue(globalOptionsAtom);
  const lookup = useAtomValue(graphqlTypeLookupAtom);
  const translate = useSpecTranslate();
  const reportToggle = useSchemaFieldTelemetry();

  const childTreeDepth = treeDepth + 1;
  const graphqlPath = parentTypeName ? `${parentTypeName}.${field.name}` : field.name;

  const hash = useUrlHash();
  const lastHashRef = useRef(hash);
  if (hash) lastHashRef.current = hash;
  const isDeepLinkTarget = isGraphqlDeepLinkAncestor(lastHashRef.current, graphqlPath);

  const expandByDefault = isWithinExpansionLevel(treeDepth, schemasExpansionLevel, 0);

  const expandable = isGraphqlFieldExpandable(field, treeDepth, maxExpandDepth, lookup);
  const args = field.args ?? [];
  const hasArgs = args.length > 0;
  const [expandedTypes, setExpandedTypes] = useCollapsibleState(
    expandable ? sectionKey : undefined,
    expandByDefault,
    isDeepLinkTarget,
  );
  const [expandedArguments, setExpandedArguments] = useCollapsibleState(
    expandable && hasArgs ? sectionKey : undefined,
    expandByDefault,
    isDeepLinkTarget,
  );

  const isDeprecated = !!field.deprecationReason;
  const isRequired = !!isArgument && !!field.required;
  const returnTypeFieldCount = countNamedTypeFields(field.type.name, lookup);
  const typeEstimatedHeight = returnTypeFieldCount * ESTIMATED_FIELD_ROW_HEIGHT;
  const argsEstimatedHeight = args.length * ESTIMATED_FIELD_ROW_HEIGHT;
  const toggleArguments = (): void => {
    const next = !expandedArguments;
    reportToggle({ depth: treeDepth, expanded: next, childCount: args.length, kind: 'arguments' });
    setExpandedArguments(next);
  };
  const toggleReturnType = (): void => {
    const next = !expandedTypes;
    reportToggle({
      depth: treeDepth,
      expanded: next,
      childCount: returnTypeFieldCount,
      kind: 'returnType',
    });
    setExpandedTypes(next);
  };
  const showBorder = !expandable || !expandedTypes;
  const fieldId = isArgument
    ? parentTypeName
      ? `arg-${parentTypeName}-${field.name}`
      : `arg-${field.name}`
    : parentTypeName
      ? `${parentTypeName}-${field.name}`
      : field.name;
  const collapsedArgs = args.map((arg) => ({ name: arg.name, required: !!arg.required }));

  const requiresScopesDirective = useMemo(
    () =>
      parentRequiresScopes !== undefined
        ? mergeRequiresScopes(field.requiresScopes, parentRequiresScopes)
        : null,
    [field.requiresScopes, parentRequiresScopes],
  );

  const graphqlSuffix = useMemo(
    () =>
      buildGraphqlSuffix({
        t: isArgument ? 'argument' : 'field',
        path: graphqlPath,
        arg: isArgument ? field.name : undefined,
      }),
    [graphqlPath, isArgument, field.name],
  );

  const deepLinkUrl = useDeepLinkUrl(graphqlSuffix);

  return (
    <div id={getDeepLinkId(deepLinkUrl) ?? fieldId}>
      <FieldWrapper $showBorder={showBorder}>
        <FieldNameBox>
          {deepLinkUrl && (
            <DeepLinkAnchor to={deepLinkUrl} label={`link to ${field.name}`} variant="field" />
          )}
          <FieldName $isDeprecated={isDeprecated}>{field.name}</FieldName>
          <GraphQLReturnTypeDetails
            typeRef={field.type}
            inline={!hasArgs}
            deprecated={isDeprecated}
            required={isRequired}
          />
        </FieldNameBox>

        {field.defaultValue !== undefined && (
          <PanelAnnotation>
            {translate('defaultValue', 'Default')}:{' '}
            <InlineCode>{JSON.stringify(field.defaultValue)}</InlineCode>
          </PanelAnnotation>
        )}

        {field.description && (
          <PanelAnnotation>{renderDescription(field.description)}</PanelAnnotation>
        )}

        {field.directives?.map((directive, index) => (
          <GraphQLAppliedDirective key={index} directive={directive} />
        ))}

        {field.deprecationReason && <DeprecationReason reason={field.deprecationReason} />}

        {expandable && (
          <ExpandableFieldBody $contrast={!contrast}>
            {hasArgs && (
              <ViewNested
                expanded={expandedArguments}
                level={treeDepth}
                expandText={translate('arguments.show', 'Show arguments')}
                collapseText={translate('arguments.hide', 'Hide arguments')}
                collapsedArgs={collapsedArgs}
                onClick={toggleArguments}
              >
                <LazyMount
                  forceMount={isDeepLinkTarget || expandByDefault}
                  estimatedHeight={argsEstimatedHeight}
                >
                  <GraphQLArgumentsSection
                    args={args}
                    fieldExpandLevel={childTreeDepth}
                    parentName={graphqlPath}
                    sectionKey={sectionKey}
                  />
                </LazyMount>
              </ViewNested>
            )}
            <ViewNested
              expanded={expandedTypes}
              level={treeDepth}
              expandText={translate('returnTypes.show', 'Show return type')}
              collapseText={translate('returnTypes.hide', 'Hide return type')}
              onClick={toggleReturnType}
            >
              <LazyMount
                forceMount={isDeepLinkTarget || expandByDefault}
                estimatedHeight={typeEstimatedHeight}
              >
                <GraphQLTypeViewByName
                  typeName={field.type.name}
                  contrast={!contrast}
                  fieldExpandLevel={childTreeDepth}
                  sectionKey={sectionKey}
                  parentPath={graphqlPath}
                />
              </LazyMount>
            </ViewNested>
          </ExpandableFieldBody>
        )}
        <RequiresScopesButton directive={requiresScopesDirective} />
      </FieldWrapper>
    </div>
  );
}

export const GraphQLFieldView = memo<GraphQLFieldViewProps>(GraphQLFieldViewComponent);
