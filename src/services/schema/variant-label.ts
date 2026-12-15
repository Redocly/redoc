import type { SchemaNode } from '../../types/schema.js';

import { buildDisplayType, isNullable, schemaType, stringifyValue } from './propertyBuilder.js';

export type VariantLabel = {
  label: string;
  typeLabel: string;
};

export function deriveVariantLabel(variant: SchemaNode, parentSchema: SchemaNode): VariantLabel {
  const variantMergedWithParent =
    (variant as unknown) === false ? variant : { type: parentSchema.type, ...variant };
  const varType = schemaType(variantMergedWithParent);
  const { typePrefix, displayType, displayFormat } = buildDisplayType(
    variantMergedWithParent,
    varType,
  );
  let typeLabel = `${typePrefix}${displayType}`;
  if (displayFormat) typeLabel += ` (${displayFormat})`;
  const label =
    variant.title ||
    variant['x-original-ref']?.split('/').pop() ||
    (variant.const !== undefined ? stringifyValue(variant.const) : undefined) ||
    typeLabel;
  return { label, typeLabel };
}

/**
 * The type of a variant that has its own `oneOf`, `anyOf` or discriminator, without the types of
 * those nested options: `object`, or `object or null` when the variant can be null. `object` when
 * the variant declares no type.
 */
export function deriveOwnTypeLabel(variant: SchemaNode, parentSchema: SchemaNode): string {
  const { oneOf: _oneOf, anyOf: _anyOf, ...own } = variant;
  const { typeLabel } = deriveVariantLabel(
    isNullable(variant) ? { ...own, nullable: true } : own,
    parentSchema,
  );
  return typeLabel === 'any' ? 'object' : typeLabel;
}
