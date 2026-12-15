import type { ReactElement } from 'react';

import { ConstraintBadge, SchemaTypeLabel, TypeHeaderRow } from '../styled.js';

/** The type label of an object that no field row prints (a body, an array item): its type unless plain `object`, then its constraints; `null` when there is nothing to show. */
export function renderRootTypeHeader(type: string): ReactElement | null {
  const [typeName, ...rest] = type.split(/,\s*/);
  const constraints = rest.filter(Boolean);
  const showType = Boolean(typeName) && typeName !== 'object';
  if (!showType && constraints.length === 0) return null;
  return (
    <TypeHeaderRow>
      {showType ? <SchemaTypeLabel>{typeName}</SchemaTypeLabel> : null}
      {constraints.map((constraint) => (
        <ConstraintBadge key={constraint}>{constraint}</ConstraintBadge>
      ))}
    </TypeHeaderRow>
  );
}
