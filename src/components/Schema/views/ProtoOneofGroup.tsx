import { useCallback, useContext, useEffect, useMemo, type ReactElement } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { styled } from 'styled-components';

import type { OneOfChangeParams, PropertyType, SwitcherOptionType } from '../../../types/schema.js';

import { OneOfWrapper, SwitcherBadge, SwitcherWrapper } from '../styled.js';
import {
  activeOneOfSelectAtom,
  buildVariantStoreId,
  itemStoreAtom,
} from '../../../jotai/itemStore.js';
import { buildVariantStateKey } from '../../../utils/variant-state-key.js';
import { hashIsForItem, hashToElementId } from '../../../utils/deep-link.js';
import { joinWithSeparator } from '../../../utils/url.js';
import {
  DeepLinkSectionContext,
  ItemIdContext,
  useHashItemId,
} from '../../../hooks/useDeepLinkSection.js';
import { useUrlHash } from '../../../hooks/useUrlHash.js';
import { useUrlHashReassert } from '../../../hooks/useUrlHashReassert.js';
import { buildSchemaFieldSuffix } from '../hooks/useSchemaFieldDeepLink.js';
import { SchemaVariantSelector } from './SchemaVariantSelector.js';
import { PropertyFieldRow } from './PropertyFieldRow.js';

type ProtoOneofGroupProps = {
  property: PropertyType;
  level: number;
  expandByDefault?: boolean;
  isFirst?: boolean;
  fieldParentsName?: string[];
  skipReadOnly?: boolean;
  skipWriteOnly?: boolean;
  onOneOfChange?: (params: OneOfChangeParams) => void;
};

/** A proto `oneof`: its members share one row, and the selector picks the one shown. */
export function ProtoOneofGroup({
  property,
  level,
  expandByDefault,
  isFirst,
  fieldParentsName,
  skipReadOnly,
  skipWriteOnly,
  onOneOfChange,
}: ProtoOneofGroupProps): ReactElement | null {
  const itemId = useContext(ItemIdContext);
  const variantStoreId = buildVariantStoreId(itemId ?? '', useContext(DeepLinkSectionContext));
  const oneOfState = useAtomValue(
    useMemo(() => activeOneOfSelectAtom(variantStoreId), [variantStoreId]),
  );
  const setItemState = useSetAtom(itemStoreAtom(variantStoreId));
  const options = property.switcher?.options;
  const optionEntries = useMemo(() => Object.entries(options ?? {}), [options]);
  const stateKey = buildVariantStateKey(fieldParentsName, `oneof ${property.protoOneof}`);
  const reassert = useUrlHashReassert();
  const hashIdx = useMemberIndexFromHash(optionEntries, fieldParentsName);
  const activeIdx = oneOfState[stateKey] ?? (hashIdx === -1 ? 0 : hashIdx);

  useEffect(() => {
    if (itemId && hashIdx !== -1) {
      setItemState((prev) => ({ activeOneOf: { ...prev.activeOneOf, [stateKey]: hashIdx } }));
    }
  }, [itemId, hashIdx, stateKey, setItemState, reassert]);

  const handleSelect = useCallback(
    (idx: number) => {
      if (itemId) {
        setItemState((prev) => ({ activeOneOf: { ...prev.activeOneOf, [stateKey]: idx } }));
      }
    },
    [itemId, setItemState, stateKey],
  );

  const [memberName, option] = optionEntries[activeIdx] ?? optionEntries[0] ?? [];
  const member = memberName ? option?.properties?.[memberName] : undefined;
  if (!memberName || !member) return null;

  return (
    <ProtoOneofWrapper $isFirst={isFirst}>
      <SwitcherWrapper>
        <SwitcherBadge>{`oneof ${property.protoOneof}`}</SwitcherBadge>
        <SchemaVariantSelector
          optionEntries={optionEntries}
          activeIndex={activeIdx}
          onChange={handleSelect}
          data-testid="proto-oneof"
        />
      </SwitcherWrapper>
      <PropertyFieldRow
        name={memberName}
        property={member}
        level={level}
        expandByDefault={expandByDefault}
        fieldParentsName={fieldParentsName}
        skipReadOnly={skipReadOnly}
        skipWriteOnly={skipWriteOnly}
        onOneOfChange={onOneOfChange}
      />
    </ProtoOneofWrapper>
  );
}

function useMemberIndexFromHash(
  optionEntries: [string, SwitcherOptionType][],
  fieldParentsName: string[] | undefined,
): number {
  const hash = useUrlHash();
  const hashItemId = useHashItemId();
  const section = useContext(DeepLinkSectionContext);
  return useMemo(() => {
    if (!hash || !hashItemId || !section) return -1;
    const hashId = hashToElementId(hash);
    if (!hashIsForItem(hashId, hashItemId)) return -1;
    return optionEntries.findIndex(([name]) => {
      const fieldPath = [...(fieldParentsName ?? []), name].join('/');
      const fieldId = joinWithSeparator(
        hashItemId,
        buildSchemaFieldSuffix(section, fieldPath),
      ).toLowerCase();
      return hashId === fieldId || hashId.startsWith(`${fieldId}/`);
    });
  }, [hash, hashItemId, section, optionEntries, fieldParentsName]);
}

const ProtoOneofWrapper = styled(OneOfWrapper)<{ $isFirst?: boolean }>`
  padding-top: ${({ $isFirst }) =>
    `var(--schema-${$isFirst ? 'fist-' : ''}property-details-spacing)`};

  /* Beats the OneOfWrapper rules, which the page can load after these. */
  && {
    gap: var(--spacing-sm);
  }

  ${SwitcherBadge} {
    margin-top: 0;
  }

  > .schema-property-item {
    padding-top: 0;
  }
`;
