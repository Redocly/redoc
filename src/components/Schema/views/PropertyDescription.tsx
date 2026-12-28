import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { PropertyType } from '../../../types/schema.js';

import { globalOptionsAtom } from '../../../jotai/store.js';
import { SchemaDescription } from '../SchemaDescription.js';
import { SchemaPatternDescriptions } from './SchemaPatternDescriptions.js';

export function PropertyDescription({ property }: { property: PropertyType }): ReactElement {
  const { hideSchemaPattern } = useAtomValue(globalOptionsAtom);
  const { description, patterns } = property;

  if (!patterns || hideSchemaPattern) return <SchemaDescription value={description} />;

  // without a general description, the merge takes one of a pattern, which the table already shows
  const isInTable = patterns.some((part) => part.description === description);

  return (
    <>
      {isInTable ? null : <SchemaDescription value={description} />}
      <SchemaPatternDescriptions patterns={patterns} />
    </>
  );
}
