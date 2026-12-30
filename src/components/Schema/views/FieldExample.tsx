import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { PropertyType } from '../../../types/schema.js';

import { isStructuredExample } from '../../../types/schema.js';
import { globalOptionsAtom } from '../../../jotai/store.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { FieldDetail, FieldDetailLabel, ExampleJsonViewer } from '../styled.js';
import { ExpandableExample } from './ExpandableExample.js';

type FieldExampleProps = Pick<PropertyType, 'example' | 'otherExamples'>;

export function FieldExample({ example, otherExamples }: FieldExampleProps): ReactElement | null {
  const translate = useSpecTranslate();
  const { jsonSamplesExpandLevel } = useAtomValue(globalOptionsAtom);
  if (example === undefined) return null;

  const values = [example, ...(otherExamples ?? [])];
  const label =
    values.length > 1 ? translate('examples', 'Examples') : translate('example', 'Example');
  return (
    <FieldDetail>
      <FieldDetailLabel>{label}:</FieldDetailLabel>
      {values.map((value, index) =>
        isStructuredExample(value) ? (
          <ExampleJsonViewer
            key={index}
            data={value}
            expandLevel={jsonSamplesExpandLevel}
            controls={false}
          />
        ) : (
          <ExpandableExample key={index} value={value} />
        ),
      )}
    </FieldDetail>
  );
}
