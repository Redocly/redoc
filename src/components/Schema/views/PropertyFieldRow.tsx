import { useMemo } from 'react';
import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { OneOfChangeParams, PropertyType } from '../../../types/schema.js';
import type { BodyEncoding } from './FieldEncoding.js';

import { getSchemaEnumRowLabel } from '../utils.js';
import {
  Row,
  NameWrapper,
  ParentPrefix,
  PropertyName,
  RequiredLabel,
  DeprecatedBadge,
  AccessLabel,
  AdditionalPropertyLabel,
  RecursiveLabel,
  FieldDetail,
  FieldDetailLabel,
  DefaultValueTag,
  FieldDetailValue,
  PropertyItem,
} from '../styled.js';
import { PropertyDescription } from './PropertyDescription.js';
import { SchemaExternalDocs } from '../SchemaExternalDocs.js';
import { SchemaEnumValues } from './SchemaEnumValues.js';
import { SchemaEnumDescriptions } from './SchemaEnumDescriptions.js';
import { VendorExtensions } from '../../common/VendorExtensions.js';
import { DeepLinkAnchor } from '../../common/DeepLinkAnchor.js';
import { renderPropertyBadge } from '../../common/Badge.js';
import { getDeepLinkId, stripVariantMarkers } from '../../../utils/deep-link.js';
import { getExtensionsForDisplay } from '../../../utils/extract-extensions.js';
import { splitBadgesByPosition } from '../../../utils/split-badges-by-position.js';
import { globalOptionsAtom } from '../../../jotai/store.js';
import { PropertyRenderer } from './PropertyRenderer.js';
import { PropertyTypeLabel } from './PropertyTypeLabel.js';
import { CollapsibleNestedFields } from './CollapsibleNestedFields.js';
import { useSchemaFieldDeepLink } from '../hooks/useSchemaFieldDeepLink.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { Examples } from './Examples.js';
import { FieldExample } from './FieldExample.js';
import {
  FieldContentTypes,
  FieldHeaders,
  nestedBodyEncoding,
  nestedPartsWithHeaders,
  useLinksToPartHeaders,
} from './FieldEncoding.js';
import { Pattern } from './Pattern.js';

type PropertyFieldRowProps = {
  name: string;
  property: PropertyType;
  level: number;
  expandByDefault?: boolean;
  isFirst?: boolean;
  fieldParentsName?: string[];
  skipReadOnly?: boolean;
  skipWriteOnly?: boolean;
  onOneOfChange?: (params: OneOfChangeParams) => void;
  bodyEncoding?: BodyEncoding;
};

export function PropertyFieldRow({
  name,
  property,
  level,
  expandByDefault,
  isFirst,
  fieldParentsName = [],
  skipReadOnly,
  skipWriteOnly,
  onOneOfChange,
  bodyEncoding,
}: PropertyFieldRowProps): ReactElement {
  const { hidePropertiesPrefix, showExtensions } = useAtomValue(globalOptionsAtom);
  const translate = useSpecTranslate();

  const hasSwitcher = Boolean(property.switcher);
  const switcherPrintsDescription = hasSwitcher && property.switcher?.type !== 'discriminator';
  const hasCollapsibleNested =
    !property.isCircular &&
    (!!property.properties || !!(property.items && property.items.length > 0));

  const fieldPath = useMemo(() => {
    return [...fieldParentsName, name].join('/');
  }, [fieldParentsName, name]);
  const propertyDeepLink = useSchemaFieldDeepLink(fieldPath);
  const displayName = property.displayName ?? name;

  const enumValues = property.enum;
  const enumDescriptions = enumValues && !Array.isArray(enumValues) ? enumValues : undefined;
  const enumArray = enumValues && Array.isArray(enumValues) ? enumValues : undefined;

  const extensionsRecord = getExtensionsForDisplay(property.extensions ?? {}, showExtensions);

  const childEncoding = useMemo(
    () => bodyEncoding && nestedBodyEncoding(bodyEncoding, name),
    [bodyEncoding, name],
  );

  const isLinkedIntoNestedPart = useLinksToPartHeaders(
    useMemo(() => nestedPartsWithHeaders(childEncoding), [childEncoding]),
  );

  const nestedSchemaRenderer = useMemo(() => {
    if (hasSwitcher && property.switcher?.type !== 'discriminator') {
      return (
        <PropertyRenderer
          property={property}
          level={level + 1}
          expandByDefault={expandByDefault}
          fieldParentsName={[...fieldParentsName, name]}
          skipReadOnly={skipReadOnly}
          skipWriteOnly={skipWriteOnly}
          onOneOfChange={onOneOfChange}
          bodyEncoding={childEncoding}
        />
      );
    }
    if ((hasSwitcher && property.switcher?.type === 'discriminator') || hasCollapsibleNested) {
      return (
        <CollapsibleNestedFields
          level={level}
          expandByDefault={expandByDefault}
          required={property.isRequired}
          skipReadOnly={skipReadOnly}
          skipWriteOnly={skipWriteOnly}
          property={property}
          fieldPath={fieldPath}
          isLinkedInto={isLinkedIntoNestedPart}
        >
          <PropertyRenderer
            property={property}
            level={level + 1}
            fieldParentsName={[...fieldParentsName, name]}
            skipReadOnly={skipReadOnly}
            skipWriteOnly={skipWriteOnly}
            onOneOfChange={onOneOfChange}
            bodyEncoding={childEncoding}
          />
        </CollapsibleNestedFields>
      );
    }

    return null;
  }, [
    expandByDefault,
    fieldParentsName,
    fieldPath,
    hasCollapsibleNested,
    hasSwitcher,
    level,
    name,
    property,
    skipReadOnly,
    skipWriteOnly,
    onOneOfChange,
    childEncoding,
    isLinkedIntoNestedPart,
  ]);

  const { before: beforeBadges, after: afterBadges } = splitBadgesByPosition(property.badges);

  return (
    <PropertyItem
      $isFirst={isFirst}
      id={getDeepLinkId(propertyDeepLink)}
      className="schema-property-item"
    >
      <Row>
        <NameWrapper>
          {propertyDeepLink && (
            <DeepLinkAnchor
              to={propertyDeepLink}
              label={`link to ${displayName}`}
              variant="field"
            />
          )}
          {!hidePropertiesPrefix &&
            fieldParentsName.map((parentName, index) => {
              const parentDisplayName = stripVariantMarkers(parentName);
              if (!parentDisplayName) return null;
              return (
                <ParentPrefix key={index}>
                  {parentDisplayName}.{'\u200B'}
                </ParentPrefix>
              );
            })}
          {beforeBadges.map(renderPropertyBadge)}
          <PropertyName $deprecated={property.isDeprecated} className="schema-name">
            {displayName}
          </PropertyName>
        </NameWrapper>
        <PropertyTypeLabel property={property} />
        <Pattern pattern={property.pattern} />
        {bodyEncoding ? <FieldContentTypes name={name} bodyEncoding={bodyEncoding} /> : null}
        {property.accessMode ? <AccessLabel>{property.accessMode}</AccessLabel> : null}
        {property.isRequired ? (
          <RequiredLabel>{translate('required', 'required')}</RequiredLabel>
        ) : null}
        {property.isDeprecated ? (
          <DeprecatedBadge>{translate('badges.deprecated', 'deprecated')}</DeprecatedBadge>
        ) : null}
        {property.isAdditionalProperty ? (
          <AdditionalPropertyLabel>
            {translate('additionalProperties', 'additional property')}
          </AdditionalPropertyLabel>
        ) : null}
        {property.isPatternProperty ? (
          <AdditionalPropertyLabel>
            {translate('patternProperties', 'pattern property')}
          </AdditionalPropertyLabel>
        ) : null}
        {property.isCircular ? (
          <RecursiveLabel>{translate('recursive', 'Recursive')}</RecursiveLabel>
        ) : null}
        {afterBadges.map(renderPropertyBadge)}
      </Row>

      {switcherPrintsDescription ? null : <PropertyDescription property={property} />}

      <VendorExtensions extensions={extensionsRecord} />

      {switcherPrintsDescription ? null : (
        <SchemaExternalDocs externalDocs={property.externalDocs} />
      )}

      {property.default !== undefined ? (
        <FieldDetail>
          <FieldDetailLabel>{translate('default', 'Default')}:</FieldDetailLabel>
          <DefaultValueTag>{property.default}</DefaultValueTag>
        </FieldDetail>
      ) : null}

      {enumDescriptions ? (
        <SchemaEnumDescriptions values={enumDescriptions} type={property.type} />
      ) : enumArray && enumArray.length > 0 ? (
        <SchemaEnumValues
          label={getSchemaEnumRowLabel(property.type, enumArray.length)}
          values={enumArray}
          protoNames={property.protoType !== undefined}
        />
      ) : null}

      <FieldExample example={property.example} otherExamples={property.otherExamples} />

      <Examples examples={property.examples} />

      {property.const !== undefined ? (
        <FieldDetail>
          <FieldDetailLabel>{translate('value', 'Value')}:</FieldDetailLabel>
          <FieldDetailValue translate="no">{property.const}</FieldDetailValue>
        </FieldDetail>
      ) : null}

      {bodyEncoding ? <FieldHeaders name={name} level={level} bodyEncoding={bodyEncoding} /> : null}

      {nestedSchemaRenderer}
    </PropertyItem>
  );
}
