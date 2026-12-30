import { useMemo } from 'react';
import { useAtomValue } from 'jotai';

import type { ReactElement, ReactNode } from 'react';
import type { TFunction } from '../../../hooks/useTranslate.js';
import type { PropertyType } from '../../../types/schema.js';

import { cycleColorsByLevel } from '../utils.js';
import { ShowProperty, CircleIconSpan, NestedWrapper, StyledNested } from '../styled.js';
import { tryDecodeURIComponent } from '../../../utils/string.js';
import { SrOnly } from '../../common/SrOnly.js';
import { stripArrayMarkers } from '../../../utils/deep-link.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { useSchemaFieldTelemetry } from '../../../telemetry/index.js';
import { useUrlHash } from '../../../hooks/useUrlHash.js';
import { globalOptionsAtom } from '../../../jotai/store.js';
import { isWithinExpansionLevel, isRequiredAutoExpanded } from '../../../utils/expansion.js';
import { useSectionBaselineKey } from '../hooks/useSchemaFieldDeepLink.js';
import { useCollapsibleState } from '../../../hooks/useExpandableSection.js';
import { LazyMount } from '../../common/LazyMount.js';

const COLLAPSIBLE_NESTED_DEFAULT_FALLBACK = 0;

export function getCollapsibleNestedInitialExpanded(
  expandByDefault?: boolean,
  decorationLevel?: number,
  schemasExpansionLevel?: number,
  fallback = COLLAPSIBLE_NESTED_DEFAULT_FALLBACK,
): boolean {
  return Boolean(
    expandByDefault &&
    isWithinExpansionLevel(decorationLevel ?? 0, schemasExpansionLevel, fallback),
  );
}

export function useIsDeepLinkTarget(fieldPath: string | undefined): boolean {
  const hash = useUrlHash();
  return useMemo(() => {
    if (!fieldPath || !hash) return false;
    const decoded = tryDecodeURIComponent(hash.slice(1)).toLowerCase();
    const normalizedPath = fieldPath.toLowerCase();
    if (
      decoded.includes(`path=${normalizedPath}/`) ||
      decoded.includes(`path=${normalizedPath}&`) ||
      decoded.includes(`path=${normalizedPath}[]`)
    ) {
      return true;
    }

    // Legacy deep links carry no `[]` array markers.
    const strippedPath = stripArrayMarkers(normalizedPath);
    if (strippedPath === normalizedPath) return false;
    const strippedHash = stripArrayMarkers(decoded);
    return (
      strippedHash.includes(`path=${strippedPath}/`) ||
      strippedHash.includes(`path=${strippedPath}&`) ||
      strippedHash.endsWith(`&path=${strippedPath}`) ||
      strippedHash.endsWith(`/path=${strippedPath}`)
    );
  }, [fieldPath, hash]);
}

export type CollapsibleNestedFieldsProps = {
  /** Indent / circle color level (same as `PropertyFieldRow` row `level` for nested chrome). */
  level: number;
  skipReadOnly?: boolean;
  skipWriteOnly?: boolean;
  property: NestedFieldsProperty;
  children: ReactNode;
  fieldPath?: string;
  expandByDefault?: boolean;
  required?: boolean;
  /** Opens the fields when the URL links into them through another path than `fieldPath`. */
  isLinkedInto?: boolean;
};

type NestedFieldsProperty = Pick<PropertyType, 'properties' | 'items' | 'switcher' | 'protoType'>;

type NestedFieldCount = { count: number; isArray: boolean };

export function countNestedFields(
  property: Pick<PropertyType, 'properties' | 'items' | 'switcher'>,
  skipReadOnly?: boolean,
  skipWriteOnly?: boolean,
): NestedFieldCount | null {
  const countVisibleProperties = (props: Record<string, PropertyType>): number =>
    Object.values(props).filter((prop) => {
      if (skipReadOnly && prop.accessMode === 'read-only') return false;
      if (skipWriteOnly && prop.accessMode === 'write-only') return false;
      return true;
    }).length;

  if (property.switcher?.type === 'discriminator') {
    const firstOption = Object.values(property.switcher.options)[0];
    if (firstOption?.properties) {
      return { count: countVisibleProperties(firstOption.properties), isArray: false };
    }
  }

  if (property.properties) {
    return { count: countVisibleProperties(property.properties), isArray: false };
  }

  const firstItem = property.items?.length === 1 ? property.items[0] : undefined;
  const arrayItemProperties =
    firstItem?.properties ??
    (firstItem?.switcher ? Object.values(firstItem.switcher.options)[0]?.properties : undefined);

  if (arrayItemProperties) {
    return { count: countVisibleProperties(arrayItemProperties), isArray: true };
  }

  return null;
}

export function buildNestedFieldsLabel(
  property: NestedFieldsProperty,
  skipReadOnly?: boolean,
  skipWriteOnly?: boolean,
  translate?: TFunction,
): string {
  const show = translate ? translate('actions.show', 'Show') : 'Show';
  const nested = countNestedFields(property, skipReadOnly, skipWriteOnly);

  if (!nested) {
    return `${show} ${translate ? translate('details', 'details') : 'details'}`;
  }

  const { count, isArray } = nested;
  const parts = [show];

  if (count !== 1) parts.push(String(count));
  if (property.protoType) {
    const noun = count === 1 ? 'field' : 'fields';
    parts.push(translate ? translate(`grpc.${noun}`, noun) : noun);
    return parts.join(' ');
  }
  if (isArray) parts.push(translate ? translate('array', 'array') : 'array');

  const keyword = count === 1 ? 'property' : 'properties';
  parts.push(translate ? translate(keyword, keyword) : keyword);

  return parts.join(' ');
}

const NESTED_ROW_HEIGHT = 40;

export function CollapsibleNestedFields({
  level,
  skipReadOnly,
  skipWriteOnly,
  property,
  children,
  fieldPath,
  expandByDefault,
  required,
  isLinkedInto,
}: CollapsibleNestedFieldsProps): ReactElement {
  const isDeepLinkTarget = useIsDeepLinkTarget(fieldPath) || Boolean(isLinkedInto);
  const { schemasExpansionLevel } = useAtomValue(globalOptionsAtom);
  const [isExpanded, setExpanded] = useCollapsibleState(
    useSectionBaselineKey(),
    getCollapsibleNestedInitialExpanded(expandByDefault, level, schemasExpansionLevel) ||
      isRequiredAutoExpanded(level, required, schemasExpansionLevel),
    isDeepLinkTarget,
  );

  const translate = useSpecTranslate();
  const reportToggle = useSchemaFieldTelemetry();
  const nestedLabel = useMemo(
    () => buildNestedFieldsLabel(property, skipReadOnly, skipWriteOnly, translate),
    [property, skipReadOnly, skipWriteOnly, translate],
  );
  const nested = useMemo(
    () => countNestedFields(property, skipReadOnly, skipWriteOnly),
    [property, skipReadOnly, skipWriteOnly],
  );
  const estimatedHeight = nested && nested.count > 0 ? nested.count * NESTED_ROW_HEIGHT : undefined;

  const toggleNested = (): void => {
    const expanded = !isExpanded;
    reportToggle({
      depth: level,
      expanded,
      kind: 'property',
      ...(nested ? { childCount: nested.count, isArray: nested.isArray } : {}),
    });
    setExpanded(expanded);
  };

  return (
    <NestedWrapper data-schema-nested-open={isExpanded ? 'true' : 'false'}>
      <ShowProperty type="button" aria-expanded={isExpanded} onClick={toggleNested}>
        <CircleIcon sign={isExpanded ? '−' : '+'} level={level} expanded={isExpanded} />
        {isExpanded ? <SrOnly>{nestedLabel}</SrOnly> : <span>{nestedLabel}</span>}
      </ShowProperty>
      {isExpanded && (
        <StyledNested $level={level}>
          <LazyMount forceMount={isDeepLinkTarget} estimatedHeight={estimatedHeight}>
            {children}
          </LazyMount>
        </StyledNested>
      )}
    </NestedWrapper>
  );
}

function CircleIcon({
  sign,
  level = 0,
  expanded,
}: {
  sign: string;
  level?: number;
  expanded?: boolean;
}): ReactElement {
  const color = expanded ? cycleColorsByLevel(level) : undefined;
  return (
    <CircleIconSpan aria-hidden="true" $color={color}>
      {sign}
    </CircleIconSpan>
  );
}
