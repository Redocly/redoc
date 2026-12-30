import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { OneOfChangeParams, PropertyType } from '../../../types/schema.js';
import type { BodyEncoding } from './FieldEncoding.js';

import { PropertyList } from '../styled.js';
import { variantMarkersOnly } from '../../../utils/deep-link.js';
import { globalOptionsAtom } from '../../../jotai/store.js';
import { isWithinExpansionLevel } from '../../../utils/expansion.js';
import { PropertyFieldRow } from './PropertyFieldRow.js';
import { ProtoOneofGroup } from './ProtoOneofGroup.js';
import { renderRootTypeHeader } from './RootTypeHeader.js';

type ObjectRendererProps = {
  property: PropertyType;
  level: number;
  expandByDefault?: boolean;
  fieldParentsName?: string[];
  skipReadOnly?: boolean;
  skipWriteOnly?: boolean;
  onOneOfChange?: (params: OneOfChangeParams) => void;
  bodyEncoding?: BodyEncoding;
};

export function ObjectRenderer({
  property,
  level,
  expandByDefault,
  fieldParentsName,
  skipReadOnly,
  skipWriteOnly,
  onOneOfChange,
  bodyEncoding,
}: ObjectRendererProps): ReactElement {
  const { schemasExpansionLevel } = useAtomValue(globalOptionsAtom);
  const properties = property.properties;
  if (!properties || Object.keys(properties).length === 0) {
    return <></>;
  }

  const expand = expandByDefault ?? isWithinExpansionLevel(level, schemasExpansionLevel, 1);
  const header = level <= 1 ? renderRootTypeHeader(property.type) : null;

  const entries = Object.entries(properties).filter(([, prop]) => {
    if (skipReadOnly && prop.accessMode === 'read-only') return false;
    if (skipWriteOnly && prop.accessMode === 'write-only') return false;
    return true;
  });

  return (
    <PropertyList>
      {header}
      {entries.map(([name, prop], index) => {
        const parentsName = level > 1 ? fieldParentsName : variantMarkersOnly(fieldParentsName);
        if (prop.protoOneof !== undefined) {
          return (
            <ProtoOneofGroup
              key={name}
              property={prop}
              level={level}
              expandByDefault={expand}
              isFirst={!header && index === 0}
              fieldParentsName={parentsName}
              skipReadOnly={skipReadOnly}
              skipWriteOnly={skipWriteOnly}
              onOneOfChange={onOneOfChange}
            />
          );
        }
        return (
          <PropertyFieldRow
            key={name}
            name={name}
            property={prop}
            level={level}
            expandByDefault={expand}
            isFirst={!header && index === 0}
            fieldParentsName={parentsName}
            skipReadOnly={skipReadOnly}
            skipWriteOnly={skipWriteOnly}
            onOneOfChange={onOneOfChange}
            bodyEncoding={bodyEncoding}
          />
        );
      })}
    </PropertyList>
  );
}
