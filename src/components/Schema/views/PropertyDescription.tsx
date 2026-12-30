import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { PatternPart, PropertyType } from '../../../types/schema.js';

import { globalOptionsAtom } from '../../../jotai/store.js';
import { SchemaDescription } from '../SchemaDescription.js';
import { SchemaPatternDescriptions } from './SchemaPatternDescriptions.js';

type Description = PropertyType['description'];

function DescribedPatterns({
  description,
  patterns,
}: {
  description: Description;
  patterns: PatternPart[];
}): ReactElement {
  const { hideSchemaPattern } = useAtomValue(globalOptionsAtom);

  if (hideSchemaPattern) return <SchemaDescription value={description} />;

  const isInTable = patterns.some((part) => part.description === description);

  return (
    <>
      {isInTable ? null : <SchemaDescription value={description} />}
      <SchemaPatternDescriptions patterns={patterns} />
    </>
  );
}

/** The description of a property, with one row for each pattern when `allOf` combines described patterns. */
export function PropertyDescription({ property }: { property: PropertyType }): ReactElement {
  const { description, patterns } = property;

  return patterns ? (
    <DescribedPatterns description={description} patterns={patterns} />
  ) : (
    <SchemaDescription value={description} />
  );
}
