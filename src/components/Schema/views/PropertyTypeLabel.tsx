import type { ReactElement } from 'react';
import type { PropertyType } from '../../../types/schema.js';

import { SchemaTypeLabel } from '../styled.js';
import { SchemaTitleLabel } from './SchemaTitleLabel.js';
import { ProtoTypeName } from './ProtoTypeName.js';

export function PropertyTypeLabel({ property }: { property: PropertyType }): ReactElement {
  if (property.protoType) return <ProtoTypeName label={property.protoType} />;
  return (
    <>
      <SchemaTypeLabel>{property.type}</SchemaTypeLabel>
      <SchemaTitleLabel title={property.title} schemaName={property.schemaName} />
    </>
  );
}
