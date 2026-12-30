import { useCallback, useContext, useEffect, useMemo, type ReactElement } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { selectAtom } from 'jotai/utils';

import type {
  OneOfChangeParams,
  PropertyType,
  SwitcherOptionType,
  SwitcherType,
} from '../../../types/schema.js';
import type { BodyEncoding } from './FieldEncoding.js';

import { SECTION_ATTR } from '../../../constants/openapi.js';
import {
  PropertyList,
  Row,
  OneOfWrapper,
  OptionSwitcherWrapper,
  SwitcherWrapper,
  SwitcherBadge,
  PrimitiveOptionWrapper,
  SchemaTypeLabel,
  AccessLabel,
} from '../styled.js';
import { SchemaDescription } from '../SchemaDescription.js';
import { SchemaExternalDocs } from '../SchemaExternalDocs.js';
import { SchemaEnumValues } from './SchemaEnumValues.js';
import { SchemaEnumDescriptions } from './SchemaEnumDescriptions.js';
import { getSchemaEnumRowLabel } from '../utils.js';
import {
  itemStoreAtom,
  activeDiscriminatorSelectAtom,
  activeOneOfSelectAtom,
  buildVariantStoreId,
} from '../../../jotai/itemStore.js';
import { buildVariantStateKey } from '../../../utils/variant-state-key.js';
import { globalOptionsAtom } from '../../../jotai/store.js';
import { isWithinExpansionLevel } from '../../../utils/expansion.js';
import { DeepLinkSectionContext, ItemIdContext } from '../../../hooks/useDeepLinkSection.js';
import { SchemaTitleLabel } from './SchemaTitleLabel.js';
import { appendVariantSuffix, variantMarkersOnly } from '../../../utils/deep-link.js';
import { useVariantIndexFromHash } from '../hooks/useVariantIndexFromHash.js';
import { useUrlHashReassert } from '../../../hooks/useUrlHashReassert.js';
import { PropertyRenderer } from './PropertyRenderer.js';
import { PropertyFieldRow } from './PropertyFieldRow.js';
import { DiscriminatorPropertyRow } from './DiscriminatorPropertyRow.js';
import { SchemaVariantSelector } from './SchemaVariantSelector.js';
import { CollapsibleNestedFields } from './CollapsibleNestedFields.js';
import { renderRootTypeHeader } from './RootTypeHeader.js';

function sharedHostProperties(
  hostProps: Record<string, PropertyType>,
  { sharesOnlyDiscriminator, propertyName }: SwitcherType,
): Record<string, PropertyType> {
  if (!sharesOnlyDiscriminator) return hostProps;
  const discriminatorProp = propertyName === undefined ? undefined : hostProps[propertyName];
  return propertyName && discriminatorProp ? { [propertyName]: discriminatorProp } : {};
}

type DiscriminatorRow = {
  propertyName: string;
  optionEntries: [string, SwitcherOptionType][];
  activeIdx: number;
  onSelect: (idx: number) => void;
  fieldParentsName: string[];
};

type OuterProperties = Record<string, { prop: PropertyType; fieldParentsName: string[] }>;

type SwitcherRendererProps = {
  property: PropertyType;
  level: number;
  expandByDefault?: boolean;
  fieldParentsName?: string[];
  skipReadOnly?: boolean;
  skipWriteOnly?: boolean;
  onOneOfChange?: (params: OneOfChangeParams) => void;
  outerDiscriminators?: DiscriminatorRow[];
  outerProperties?: OuterProperties;
  isArrayItem?: boolean;
  bodyEncoding?: BodyEncoding;
};

export function SwitcherRenderer({
  property,
  level,
  expandByDefault,
  fieldParentsName,
  skipReadOnly,
  skipWriteOnly,
  onOneOfChange,
  outerDiscriminators,
  outerProperties,
  isArrayItem,
  bodyEncoding,
}: SwitcherRendererProps): ReactElement {
  const switcher = property.switcher;
  if (!switcher) {
    return <></>;
  }

  if (switcher.type === 'oneOf') {
    return (
      <OneOfSwitcher
        property={property}
        switcher={switcher}
        level={level}
        expandByDefault={expandByDefault}
        fieldParentsName={fieldParentsName}
        skipReadOnly={skipReadOnly}
        skipWriteOnly={skipWriteOnly}
        onOneOfChange={onOneOfChange}
        isArrayItem={isArrayItem}
        bodyEncoding={bodyEncoding}
      />
    );
  }

  return (
    <DiscriminatorSwitcher
      property={property}
      switcher={switcher}
      level={level}
      expandByDefault={expandByDefault}
      fieldParentsName={fieldParentsName}
      skipReadOnly={skipReadOnly}
      skipWriteOnly={skipWriteOnly}
      onOneOfChange={onOneOfChange}
      outerDiscriminators={outerDiscriminators}
      outerProperties={outerProperties}
      isArrayItem={isArrayItem}
      bodyEncoding={bodyEncoding}
    />
  );
}

function OneOfSwitcher({
  property,
  switcher,
  level,
  expandByDefault,
  fieldParentsName,
  skipReadOnly,
  skipWriteOnly,
  onOneOfChange,
  isArrayItem,
  isInExpandedBody,
  bodyEncoding,
}: {
  property: PropertyType;
  switcher: SwitcherType;
  level: number;
  expandByDefault?: boolean;
  fieldParentsName?: string[];
  skipReadOnly?: boolean;
  skipWriteOnly?: boolean;
  onOneOfChange?: (params: OneOfChangeParams) => void;
  isArrayItem?: boolean;
  /** The switcher is below the rows of a body that the reader already expanded. */
  isInExpandedBody?: boolean;
  bodyEncoding?: BodyEncoding;
}): ReactElement {
  const itemId = useContext(ItemIdContext);
  const variantStoreId = buildVariantStoreId(itemId ?? '', useContext(DeepLinkSectionContext));
  const oneOfState = useAtomValue(
    useMemo(() => activeOneOfSelectAtom(variantStoreId), [variantStoreId]),
  );
  const setItemState = useSetAtom(itemStoreAtom(variantStoreId));
  const optionEntries = useMemo(() => Object.entries(switcher.options), [switcher.options]);

  const schemaKey = buildVariantStateKey(fieldParentsName, switcher.label);

  const reassert = useUrlHashReassert();
  const hashIdx = useVariantIndexFromHash('oneof', optionEntries.length, fieldParentsName);
  const stateIdx = oneOfState[schemaKey];
  const activeIdx = stateIdx !== undefined ? stateIdx : hashIdx !== -1 ? hashIdx : 0;

  useEffect(() => {
    if (itemId && hashIdx !== -1) {
      setItemState((prev) => ({
        activeOneOf: { ...prev.activeOneOf, [schemaKey]: hashIdx },
      }));
    }
  }, [itemId, hashIdx, schemaKey, setItemState, reassert]);

  const handleSelect = useCallback(
    (idx: number) => {
      if (itemId) {
        setItemState((prev) => ({
          activeOneOf: { ...prev.activeOneOf, [schemaKey]: idx },
        }));
      }
      if (switcher.jsonPointer !== undefined) {
        onOneOfChange?.({ pointer: switcher.jsonPointer, index: idx });
      }
    },
    [itemId, onOneOfChange, schemaKey, setItemState, switcher.jsonPointer],
  );

  const activeOption = optionEntries[activeIdx] ?? optionEntries[0];
  const opt = activeOption?.[1];
  const mergedProperty = useMemo<PropertyType | null>(
    () =>
      opt && (opt.properties || opt.switcher || opt.items)
        ? {
            ...property,
            type: getMergedVariantType(opt),
            description: undefined,
            externalDocs: undefined,
            switcher: opt.switcher,
            properties: opt.properties,
            items: opt.items,
          }
        : null,
    [property, opt],
  );

  const variantParentsName = useMemo(
    () => appendVariantSuffix(fieldParentsName, `&oneof=${activeIdx}`),
    [fieldParentsName, activeIdx],
  );

  // A variant may carry only a nested switcher (e.g. a nullable oneOf whose
  // non-null branch is a discriminated oneOf). Discriminator variants must be
  // wrapped like object bodies — mirrors the direct-property rule in
  // PropertyFieldRow — otherwise their fields render flat at the parent level.
  // A nested One of switcher renders directly below this one, without a body to expand.
  const hasCollapsibleVariantBody =
    !isInExpandedBody &&
    mergedProperty?.switcher?.type !== 'oneOf' &&
    !!(
      mergedProperty?.properties ||
      mergedProperty?.items ||
      mergedProperty?.switcher?.type === 'discriminator'
    ) &&
    level > 1;

  const variantBody = mergedProperty !== null && (
    <PropertyRenderer
      property={mergedProperty}
      level={level}
      expandByDefault={expandByDefault}
      fieldParentsName={variantParentsName}
      skipReadOnly={skipReadOnly}
      skipWriteOnly={skipWriteOnly}
      onOneOfChange={onOneOfChange}
      bodyEncoding={bodyEncoding}
    />
  );

  const variantFieldPath = useMemo(() => variantParentsName.join('/'), [variantParentsName]);

  const wrappedVariantBody =
    mergedProperty !== null && hasCollapsibleVariantBody ? (
      <CollapsibleNestedFields
        level={level - 1}
        expandByDefault={expandByDefault}
        skipReadOnly={skipReadOnly}
        skipWriteOnly={skipWriteOnly}
        property={mergedProperty}
        fieldPath={variantFieldPath}
      >
        {variantBody}
      </CollapsibleNestedFields>
    ) : (
      variantBody
    );

  return (
    <OneOfWrapper>
      <SwitcherWrapper {...{ [SECTION_ATTR]: 'switcher' }}>
        <SwitcherBadge>{switcher.label}</SwitcherBadge>
        <SchemaVariantSelector
          optionEntries={optionEntries}
          activeIndex={activeIdx}
          onChange={handleSelect}
          data-testid="one-of-schema"
        />
      </SwitcherWrapper>
      <SchemaDescription value={property.description} />
      <SchemaExternalDocs externalDocs={property.externalDocs} />
      {opt?.description && opt.description !== property.description ? (
        <SchemaDescription value={opt.description} />
      ) : null}
      {opt?.externalDocs && opt.externalDocs.url !== property.externalDocs?.url ? (
        <SchemaExternalDocs externalDocs={opt.externalDocs} />
      ) : null}
      {isArrayItem && mergedProperty ? renderRootTypeHeader(mergedProperty.type) : null}
      {mergedProperty ? (
        wrappedVariantBody
      ) : activeOption?.[1] ? (
        <PrimitiveOptionRenderer option={activeOption[1]} label={activeOption[0]} />
      ) : null}
    </OneOfWrapper>
  );
}

function DiscriminatorSwitcher({
  property,
  switcher,
  level,
  expandByDefault,
  fieldParentsName = [],
  skipReadOnly,
  skipWriteOnly,
  onOneOfChange,
  outerDiscriminators = [],
  outerProperties = {},
  isArrayItem,
  bodyEncoding,
}: {
  property: PropertyType;
  switcher: SwitcherType;
  level: number;
  expandByDefault?: boolean;
  fieldParentsName?: string[];
  skipReadOnly?: boolean;
  skipWriteOnly?: boolean;
  onOneOfChange?: (params: OneOfChangeParams) => void;
  outerDiscriminators?: DiscriminatorRow[];
  outerProperties?: OuterProperties;
  isArrayItem?: boolean;
  bodyEncoding?: BodyEncoding;
}): ReactElement {
  const itemId = useContext(ItemIdContext);
  const variantStoreId = buildVariantStoreId(itemId ?? '', useContext(DeepLinkSectionContext));
  const discState = useAtomValue(
    useMemo(() => activeDiscriminatorSelectAtom(variantStoreId), [variantStoreId]),
  );
  const setItemState = useSetAtom(itemStoreAtom(variantStoreId));
  const optionEntries = useMemo(() => Object.entries(switcher.options), [switcher.options]);

  const hasParentPath = fieldParentsName?.length;
  const localPart = hasParentPath
    ? (switcher.propertyName ?? 'discriminator')
    : (switcher.propertyName ?? switcher.label);
  const schemaKey = buildVariantStateKey(fieldParentsName, localPart);

  const reassert = useUrlHashReassert();
  const hashIdx = useVariantIndexFromHash('d', optionEntries.length, fieldParentsName);
  const stateIdx = discState[schemaKey];
  const sameProperty = outerDiscriminators
    .filter((outer) => outer.propertyName === switcher.propertyName)
    .at(-1);
  const outerOption = sameProperty?.optionEntries[sameProperty.activeIdx];
  const matchedIdx = outerOption ? optionEntries.findIndex(([key]) => key === outerOption[0]) : -1;
  const impliedIdx =
    !outerOption || outerOption[1].isDefaultMapping
      ? -1
      : matchedIdx !== -1
        ? matchedIdx
        : optionEntries.findIndex(([, option]) => option.isDefaultMapping);
  const activeIdx =
    impliedIdx !== -1
      ? impliedIdx
      : stateIdx !== undefined
        ? stateIdx
        : hashIdx !== -1
          ? hashIdx
          : 0;

  useEffect(() => {
    if (itemId && hashIdx !== -1) {
      setItemState((prev) => ({
        activeDiscriminator: { ...prev.activeDiscriminator, [schemaKey]: hashIdx },
      }));
    }
  }, [itemId, hashIdx, schemaKey, setItemState, reassert]);

  const handleSelect = useCallback(
    (idx: number) => {
      if (itemId) {
        setItemState((prev) => ({
          activeDiscriminator: {
            ...prev.activeDiscriminator,
            [schemaKey]: idx,
          },
        }));
      }
      if (switcher.jsonPointer !== undefined) {
        onOneOfChange?.({ pointer: switcher.jsonPointer, index: idx });
      }
    },
    [itemId, onOneOfChange, schemaKey, setItemState, switcher.jsonPointer],
  );

  const activeOption = optionEntries[activeIdx] ?? optionEntries[0];
  const activeOptionProps = activeOption?.[1]?.properties ?? {};
  const variantParentsName = useMemo(
    () => appendVariantSuffix(fieldParentsName, `&d=${activeIdx}`),
    [fieldParentsName, activeIdx],
  );
  const nestedSwitcher = activeOption?.[1]?.switcher;
  const nestedOneOfOptions = useMemo(
    () => (nestedSwitcher?.type === 'oneOf' ? Object.values(nestedSwitcher.options) : []),
    [nestedSwitcher],
  );
  const nestedKey = buildVariantStateKey(variantParentsName, nestedSwitcher?.label ?? '');
  const nestedStateIdx = useAtomValue(
    useMemo(
      () => selectAtom(activeOneOfSelectAtom(variantStoreId), (picks) => picks[nestedKey]),
      [variantStoreId, nestedKey],
    ),
  );
  const nestedHashIdx = useVariantIndexFromHash(
    'oneof',
    nestedOneOfOptions.length,
    variantParentsName,
  );
  const nestedIdx = nestedStateIdx ?? (nestedHashIdx !== -1 ? nestedHashIdx : 0);
  const nestedOptionProps = (nestedOneOfOptions[nestedIdx] ?? nestedOneOfOptions[0])?.properties;
  const allProperties = useMemo(() => {
    const optionProps = activeOption?.[1]?.properties ?? {};
    const hostProperties = sharedHostProperties(property.properties ?? {}, switcher);
    const optionOrderWins = optionEntries.every(([, option]) =>
      Object.keys(hostProperties).every((name) => name in (option.properties ?? {})),
    );
    const rows = optionOrderWins ? optionProps : { ...hostProperties, ...optionProps };
    if (!nestedOptionProps) return rows;
    return Object.fromEntries(
      Object.entries(rows).map(([name, row]) => [
        name,
        name === switcher.propertyName ? row : (nestedOptionProps[name] ?? row),
      ]),
    );
  }, [activeOption, nestedOptionProps, optionEntries, property.properties, switcher]);

  const { schemasExpansionLevel } = useAtomValue(globalOptionsAtom);
  const expand = expandByDefault ?? isWithinExpansionLevel(level, schemasExpansionLevel, 1);

  const ownRow: DiscriminatorRow | undefined = switcher.propertyName
    ? {
        propertyName: switcher.propertyName,
        optionEntries,
        activeIdx,
        onSelect: handleSelect,
        fieldParentsName,
      }
    : undefined;
  const discriminatorRows =
    ownRow && impliedIdx === -1 ? [...outerDiscriminators, ownRow] : outerDiscriminators;
  const rowParentsName = level > 1 ? variantParentsName : variantMarkersOnly(variantParentsName);
  const nestedOneOf = useMemo(
    () =>
      nestedSwitcher?.type === 'oneOf'
        ? { type: property.type, switcher: withoutRows(nestedSwitcher, allProperties) }
        : undefined,
    [nestedSwitcher, allProperties, property.type],
  );

  if (nestedSwitcher?.type === 'discriminator') {
    const levelProperties: OuterProperties = Object.fromEntries(
      Object.entries(allProperties).map(([name, prop]) => [
        name,
        { prop, fieldParentsName: rowParentsName },
      ]),
    );
    return (
      <SwitcherRenderer
        property={{ ...property, properties: allProperties, switcher: nestedSwitcher }}
        level={level}
        expandByDefault={expandByDefault}
        fieldParentsName={variantParentsName}
        skipReadOnly={skipReadOnly}
        skipWriteOnly={skipWriteOnly}
        onOneOfChange={onOneOfChange}
        outerDiscriminators={discriminatorRows}
        bodyEncoding={bodyEncoding}
        outerProperties={{ ...levelProperties, ...outerProperties }}
      />
    );
  }

  const isOuterRow = (name: string) => outerDiscriminators.some((row) => row.propertyName === name);
  const names = [
    ...new Set([
      ...discriminatorRows
        .map((row) => row.propertyName)
        .filter((name) => outerDiscriminators.length > 0 || !Object.hasOwn(allProperties, name)),
      ...Object.keys(allProperties),
    ]),
  ];
  const entries = names
    .map((name): [string, PropertyType] => [
      name,
      (isOuterRow(name) ? outerProperties[name]?.prop : undefined) ??
        allProperties[name] ?? { type: 'string' },
    ])
    .filter(([, prop]) => {
      if (skipReadOnly && prop.accessMode === 'read-only') return false;
      if (skipWriteOnly && prop.accessMode === 'write-only') return false;
      return true;
    });

  const header = level <= 1 || isArrayItem ? renderRootTypeHeader(property.type) : null;

  const rows = (
    <PropertyList>
      {header}
      {entries.flatMap(([name, prop], index) => {
        const rows = discriminatorRows.filter((row) => row.propertyName === name);
        if (rows.length > 0) {
          return rows.map((row, rowIdx) => (
            <DiscriminatorPropertyRow
              key={rowIdx === 0 ? name : `${name}:${rowIdx}`}
              fieldName={name}
              fieldParentsName={row.fieldParentsName}
              property={prop}
              isFirst={!header && index === 0 && rowIdx === 0}
              optionEntries={row.optionEntries}
              activeIdx={row.activeIdx}
              onSelect={row.onSelect}
              bodyEncoding={bodyEncoding}
            />
          ));
        }

        return (
          <PropertyFieldRow
            key={name}
            name={name}
            property={prop}
            level={level}
            expandByDefault={expand}
            isFirst={!header && index === 0}
            fieldParentsName={
              Object.hasOwn(activeOptionProps, name)
                ? rowParentsName
                : (outerProperties[name]?.fieldParentsName ?? rowParentsName)
            }
            skipReadOnly={skipReadOnly}
            skipWriteOnly={skipWriteOnly}
            onOneOfChange={onOneOfChange}
            bodyEncoding={bodyEncoding}
          />
        );
      })}
    </PropertyList>
  );
  if (!nestedOneOf) return rows;

  return (
    <>
      {rows}
      <OptionSwitcherWrapper>
        <OneOfSwitcher
          property={nestedOneOf}
          switcher={nestedOneOf.switcher}
          isInExpandedBody
          level={level}
          expandByDefault={expandByDefault}
          fieldParentsName={variantParentsName}
          skipReadOnly={skipReadOnly}
          skipWriteOnly={skipWriteOnly}
          onOneOfChange={onOneOfChange}
          bodyEncoding={bodyEncoding}
        />
      </OptionSwitcherWrapper>
    </>
  );
}

function withoutRows(switcher: SwitcherType, rows: Record<string, PropertyType>): SwitcherType {
  const options = Object.entries(switcher.options).map(([key, option]) => [
    key,
    {
      ...option,
      ...(option.properties && {
        properties: Object.fromEntries(
          Object.entries(option.properties).filter(([name]) => !Object.hasOwn(rows, name)),
        ),
      }),
      ...(option.switcher?.type === 'oneOf' && { switcher: withoutRows(option.switcher, rows) }),
    },
  ]);
  return { ...switcher, options: Object.fromEntries(options) };
}

function getMergedVariantType(opt: SwitcherOptionType): string {
  const hasProperties = opt.properties && Object.keys(opt.properties).length > 0;
  if (!opt.switcher && !hasProperties && opt.items && opt.items.length > 0) {
    return 'array';
  }
  return opt.typeLabel ?? 'object';
}

function PrimitiveOptionRenderer({
  option,
  label,
}: {
  option: SwitcherOptionType;
  label: string;
}): ReactElement {
  const typeLabel = option.typeLabel ?? label;

  // What to show in parens after the type label, so a named enum reads `string, (TimePluralUnit)`:
  // the variant's `title` or, for a `$ref`'d variant, the option key. This is display text only —
  // `option.schemaName` is the component-schema name that resolves the link target.
  const displayTitle = option.title || (label !== typeLabel ? label : undefined);

  const enumValues = option.enum;
  const enumDescriptions = enumValues && !Array.isArray(enumValues) ? enumValues : undefined;
  const enumArray = enumValues && Array.isArray(enumValues) ? enumValues : undefined;

  return (
    <PrimitiveOptionWrapper>
      {option.constraints && option.constraints.length > 0 && (
        <Row>
          {option.constraints.map((c) => (
            <SchemaTypeLabel key={c}>{c}</SchemaTypeLabel>
          ))}
        </Row>
      )}
      <Row>
        <SchemaTypeLabel>{typeLabel}</SchemaTypeLabel>
        <SchemaTitleLabel title={displayTitle} schemaName={option.schemaName} />

        {option.accessMode ? <AccessLabel>{option.accessMode}</AccessLabel> : null}
      </Row>
      {enumDescriptions ? (
        <SchemaEnumDescriptions values={enumDescriptions} type={typeLabel} />
      ) : enumArray && enumArray.length > 0 ? (
        <SchemaEnumValues
          label={getSchemaEnumRowLabel(typeLabel, enumArray.length)}
          values={enumArray}
        />
      ) : null}
    </PrimitiveOptionWrapper>
  );
}
