import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { PropertyType, SwitcherOptionType } from '../../../types/schema.js';
import type { BodyEncoding } from './FieldEncoding.js';

import {
  PropertyItem,
  Row,
  NameWrapper,
  PropertyName,
  RequiredLabel,
  SchemaTypeLabel,
  SwitcherWrapper,
  SwitcherBadge,
  FieldDetail,
  FieldDetailLabel,
  FieldDetailValue,
  DefaultValueTag,
  ParentPrefix,
} from '../styled.js';
import { PropertyDescription } from './PropertyDescription.js';
import { SchemaExternalDocs } from '../SchemaExternalDocs.js';
import { SchemaEnumValues } from './SchemaEnumValues.js';
import { SchemaEnumDescriptions } from './SchemaEnumDescriptions.js';
import { getDiscriminatorEnumRender, getSchemaEnumRowLabel } from '../utils.js';
import { SchemaVariantSelector } from './SchemaVariantSelector.js';
import { SchemaTitleLabel } from './SchemaTitleLabel.js';
import { FieldContentTypes, FieldHeaders } from './FieldEncoding.js';
import { FieldExample } from './FieldExample.js';
import { Pattern } from './Pattern.js';
import { DeepLinkAnchor } from '../../common/DeepLinkAnchor.js';
import { getDeepLinkId, stripVariantMarkers } from '../../../utils/deep-link.js';
import { globalOptionsAtom } from '../../../jotai/store.js';
import { useSchemaFieldDeepLink } from '../hooks/useSchemaFieldDeepLink.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { SECTION_ATTR } from '../../../constants/openapi.js';
import { renderPropertyBadge } from '../../common/Badge.js';
import { splitBadgesByPosition } from '../../../utils/split-badges-by-position.js';

export type DiscriminatorPropertyRowProps = {
  fieldName: string;
  property: PropertyType;
  isFirst: boolean;
  optionEntries: [string, SwitcherOptionType][];
  fieldParentsName: string[];
  activeIdx: number;
  onSelect: (idx: number) => void;
  bodyEncoding?: BodyEncoding;
};

export function DiscriminatorPropertyRow({
  fieldName,
  property: prop,
  isFirst,
  optionEntries,
  activeIdx,
  fieldParentsName = [],
  onSelect,
  bodyEncoding,
}: DiscriminatorPropertyRowProps): ReactElement {
  const { hidePropertiesPrefix } = useAtomValue(globalOptionsAtom);
  const translate = useSpecTranslate();
  const { enumDescriptions, enumValues } = getDiscriminatorEnumRender(prop);
  const enumLabel = getSchemaEnumRowLabel(prop.type, enumValues.length);
  const showConstValue = prop.const !== undefined && prop.const !== '';
  const fieldPath = [...fieldParentsName, fieldName].join('/');
  const propertyDeepLink = useSchemaFieldDeepLink(fieldPath);
  const { before: beforeBadges, after: afterBadges } = splitBadgesByPosition(prop.badges);

  return (
    <PropertyItem $isFirst={isFirst} id={getDeepLinkId(propertyDeepLink)}>
      <Row>
        <NameWrapper>
          {propertyDeepLink && (
            <DeepLinkAnchor to={propertyDeepLink} label={`link to ${fieldName}`} variant="field" />
          )}
          {!hidePropertiesPrefix &&
            fieldParentsName.map((parentName, index) => {
              const displayName = stripVariantMarkers(parentName);
              if (!displayName) return null;
              return (
                <ParentPrefix key={index}>
                  {displayName}.{'\u200B'}
                </ParentPrefix>
              );
            })}
          {beforeBadges.map(renderPropertyBadge)}
          <PropertyName className="schema-name">{fieldName}</PropertyName>
        </NameWrapper>
        <SchemaTypeLabel>{prop.type}</SchemaTypeLabel>
        <SchemaTitleLabel title={prop.title} schemaName={prop.schemaName} />
        {bodyEncoding ? <FieldContentTypes name={fieldName} bodyEncoding={bodyEncoding} /> : null}
        {prop.isRequired ? (
          <RequiredLabel>{translate('required', 'required')}</RequiredLabel>
        ) : null}
        {afterBadges.map(renderPropertyBadge)}
      </Row>
      <PropertyDescription property={prop} />
      <SchemaExternalDocs externalDocs={prop.externalDocs} />
      {prop.default !== undefined ? (
        <FieldDetail>
          <FieldDetailLabel>{translate('default', 'Default')}:</FieldDetailLabel>
          <DefaultValueTag>{prop.default}</DefaultValueTag>
        </FieldDetail>
      ) : null}
      {enumDescriptions ? (
        <SchemaEnumDescriptions values={enumDescriptions} />
      ) : enumValues.length > 0 ? (
        <SchemaEnumValues label={enumLabel} values={enumValues} />
      ) : null}
      <FieldExample example={prop.example} otherExamples={prop.otherExamples} />
      <Pattern pattern={prop.pattern} />
      <SwitcherWrapper {...{ [SECTION_ATTR]: 'switcher' }}>
        <SwitcherBadge>{translate('discriminator', 'Discriminator')}</SwitcherBadge>
        <SchemaVariantSelector
          optionEntries={optionEntries}
          activeIndex={activeIdx}
          onChange={onSelect}
          data-testid="discriminator-schema"
        />
      </SwitcherWrapper>
      {showConstValue ? (
        <FieldDetail>
          <FieldDetailLabel>{translate('value', 'Value')}:</FieldDetailLabel>
          <FieldDetailValue translate="no">{prop.const}</FieldDetailValue>
        </FieldDetail>
      ) : null}
      {bodyEncoding ? (
        <FieldHeaders name={fieldName} level={1} bodyEncoding={bodyEncoding} />
      ) : null}
    </PropertyItem>
  );
}
