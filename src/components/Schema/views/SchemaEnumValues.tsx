import { memo, useCallback, useMemo, useState } from 'react';
import { useAtomValue } from 'jotai';
import { styled } from 'styled-components';

import type { ReactElement } from 'react';

import { globalOptionsAtom } from '../../../jotai/store.js';
import { EnumExpandToggle, EnumRow, EnumValue, FieldDetailLabel } from '../styled.js';
import { getEnumDisplaySlice } from '../utils.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';

type SchemaEnumValuesProps = {
  label: string;
  values: unknown[];
  /** Proto enum names, printed as a `.proto` file writes them: one per line, without JSON quotes. */
  protoNames?: boolean;
};

function SchemaEnumValuesComponent({
  label,
  values,
  protoNames,
}: SchemaEnumValuesProps): ReactElement | null {
  const options = useAtomValue(globalOptionsAtom);
  const translate = useSpecTranslate();
  const maxDisplayedEnumValues =
    'maxDisplayedEnumValues' in options ? options.maxDisplayedEnumValues : undefined;
  const [isCollapsed, setIsCollapsed] = useState(true);
  const toggle = useCallback(() => setIsCollapsed((c) => !c), []);

  const { displayed, showToggle } = useMemo(
    () => getEnumDisplaySlice(values, maxDisplayedEnumValues, isCollapsed),
    [values, maxDisplayedEnumValues, isCollapsed],
  );

  if (!values.length) {
    return null;
  }

  const limit =
    typeof maxDisplayedEnumValues === 'number' && maxDisplayedEnumValues > 0
      ? maxDisplayedEnumValues
      : 0;

  const toggleLabel = isCollapsed
    ? `+${values.length - limit} ${translate('actions.more', 'more')}`
    : translate('actions.hide', 'Hide');

  const valueText = (value: unknown): string | undefined => {
    if (protoNames) return String(value);
    return JSON.stringify(value);
  };

  let Values = EnumRow;
  if (protoNames) Values = ProtoEnumValues;

  return (
    <Values data-testid="schema-enum-values">
      <FieldDetailLabel>{label}</FieldDetailLabel>
      {displayed.map((value, index) => (
        <EnumValue key={`${JSON.stringify(value)}-${index}`}>{valueText(value)}</EnumValue>
      ))}
      {showToggle && (
        <EnumExpandToggle type="button" aria-expanded={!isCollapsed} onClick={toggle}>
          {toggleLabel}
        </EnumExpandToggle>
      )}
    </Values>
  );
}

export const SchemaEnumValues = memo(SchemaEnumValuesComponent);

const ProtoEnumValues = styled(EnumRow)`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  justify-items: start;

  & > :not(:first-child) {
    grid-column: 2;
  }
`;
