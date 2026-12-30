import { Fragment } from 'react';
import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { OneOfChangeParams, PropertyType } from '../../../types/schema.js';
import type { BodyEncoding } from './FieldEncoding.js';

import {
  ArrayWrapper,
  ArrayLabel,
  ArrayClosingLabel,
  ArrayLabelValue,
  ArrayLine,
  SchemaTypeLabel,
  PropertyList,
} from '../styled.js';
import { globalOptionsAtom } from '../../../jotai/store.js';
import { appendArraySuffix } from '../../../utils/deep-link.js';
import { isWithinExpansionLevel } from '../../../utils/expansion.js';
import { getExtensionsForDisplay } from '../../../utils/extract-extensions.js';
import { VendorExtensions } from '../../common/VendorExtensions.js';
import { PropertyRenderer, printsOwnDescription } from './PropertyRenderer.js';
import { ObjectRenderer } from './ObjectRenderer.js';
import { PropertyFieldRow } from './PropertyFieldRow.js';
import { SchemaDescription } from '../SchemaDescription.js';
import { SchemaExternalDocs } from '../SchemaExternalDocs.js';

type ArrayRendererProps = {
  property: PropertyType;
  level: number;
  fieldParentsName?: string[];
  skipReadOnly?: boolean;
  skipWriteOnly?: boolean;
  onOneOfChange?: (params: OneOfChangeParams) => void;
  bodyEncoding?: BodyEncoding;
};

export function ArrayRenderer({
  property,
  level,
  fieldParentsName,
  skipReadOnly,
  skipWriteOnly,
  onOneOfChange,
  bodyEncoding,
}: ArrayRendererProps): ReactElement {
  const { schemasExpansionLevel, showExtensions } = useAtomValue(globalOptionsAtom);
  const items = property.items;
  if (!items || items.length === 0) {
    return <SchemaTypeLabel>array</SchemaTypeLabel>;
  }
  // mirrors ObjectRenderer: item rows expand their nested content per the option
  const expandByDefault = isWithinExpansionLevel(level, schemasExpansionLevel, 1);

  const updatedParentsName = fieldParentsName && appendArraySuffix(fieldParentsName);
  const isFirstLevel = level === 1;
  const isTuple = items.some((item) => item.isTupleItem || item.isAdditionalItems);

  const firstItem = items[0];
  if (!isTuple && items.length === 1 && firstItem && firstItem.switcher) {
    const switcherContent = (
      <>
        {printsOwnDescription(firstItem) ? null : (
          <>
            <SchemaDescription value={firstItem.description} />
            <SchemaExternalDocs externalDocs={firstItem.externalDocs} />
          </>
        )}
        <PropertyRenderer
          property={firstItem}
          level={level + 1}
          fieldParentsName={updatedParentsName}
          skipReadOnly={skipReadOnly}
          skipWriteOnly={skipWriteOnly}
          onOneOfChange={onOneOfChange}
          isArrayItem
        />
      </>
    );

    if (!isFirstLevel) {
      return switcherContent;
    }

    return (
      <ArrayWrapper>
        <ArrayLabel>
          <ArrayLabelValue>array [</ArrayLabelValue>
          <ArrayLine />
        </ArrayLabel>
        {switcherContent}
        <ArrayClosingLabel className="array-closing-label">
          <ArrayLine />
          <ArrayLabelValue>]</ArrayLabelValue>
        </ArrayClosingLabel>
      </ArrayWrapper>
    );
  }

  if (!isTuple && items.length === 1 && firstItem && firstItem.properties) {
    const objectContent = (
      <>
        <SchemaDescription value={firstItem.description} />
        <SchemaExternalDocs externalDocs={firstItem.externalDocs} />
        <VendorExtensions
          extensions={getExtensionsForDisplay(firstItem.extensions ?? {}, showExtensions)}
        />
        <ObjectRenderer
          property={firstItem}
          level={level}
          fieldParentsName={updatedParentsName}
          skipReadOnly={skipReadOnly}
          skipWriteOnly={skipWriteOnly}
          onOneOfChange={onOneOfChange}
        />
      </>
    );

    if (!isFirstLevel) {
      return objectContent;
    }

    return (
      <ArrayWrapper>
        <ArrayLabel>
          <ArrayLabelValue>array [</ArrayLabelValue>
          <ArrayLine />
        </ArrayLabel>
        {objectContent}
        <ArrayClosingLabel className="array-closing-label">
          <ArrayLine />
          <ArrayLabelValue>]</ArrayLabelValue>
        </ArrayClosingLabel>
      </ArrayWrapper>
    );
  }

  // indexed item rows carry the array marker in their own name (`[0]`, `[i]`),
  // so the parents are kept without the `[]` suffix, e.g. `owners.[0]`
  if (isTuple || items.length > 1) {
    return (
      <PropertyList>
        {items.map((item, index) => (
          <PropertyFieldRow
            key={index}
            name={item.isAdditionalItems ? `[${index}...]` : `[${index}]`}
            property={item}
            level={level}
            expandByDefault={expandByDefault}
            isFirst={index === 0}
            fieldParentsName={fieldParentsName}
            skipReadOnly={skipReadOnly}
            skipWriteOnly={skipWriteOnly}
            onOneOfChange={onOneOfChange}
            bodyEncoding={bodyEncoding}
          />
        ))}
      </PropertyList>
    );
  }

  // a leaf items row, or a nested array whose own row (type, constraints,
  // description) must render before its collapsed content
  const isItemsRow = firstItem && !firstItem.switcher && !firstItem.properties;
  if (isItemsRow && !isFirstLevel) {
    return (
      <PropertyList>
        <PropertyFieldRow
          name="[i]"
          property={firstItem}
          level={level}
          expandByDefault={expandByDefault}
          isFirst
          fieldParentsName={fieldParentsName}
          skipReadOnly={skipReadOnly}
          skipWriteOnly={skipWriteOnly}
          onOneOfChange={onOneOfChange}
        />
      </PropertyList>
    );
  }

  return (
    <ArrayWrapper>
      <ArrayLabel>
        <ArrayLabelValue>array [</ArrayLabelValue>
        <ArrayLine />
      </ArrayLabel>
      {items.map((item, index) => (
        <Fragment key={index}>
          {printsOwnDescription(item) ? null : (
            <>
              <SchemaDescription value={item.description} />
              <SchemaExternalDocs externalDocs={item.externalDocs} />
            </>
          )}
          <PropertyRenderer
            property={item}
            level={level + 1}
            fieldParentsName={updatedParentsName}
            skipReadOnly={skipReadOnly}
            skipWriteOnly={skipWriteOnly}
            onOneOfChange={onOneOfChange}
          />
        </Fragment>
      ))}
      <ArrayClosingLabel className="array-closing-label">
        <ArrayLine />
        <ArrayLabelValue>]</ArrayLabelValue>
      </ArrayClosingLabel>
    </ArrayWrapper>
  );
}
