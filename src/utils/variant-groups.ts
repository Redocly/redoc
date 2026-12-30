/** The most options of nested variant groups that the request sample and search expand. */
export const MAX_EXPANDED_VARIANT_OPTIONS = 64;

export type VariantGroupKind = 'anyOf' | 'oneOf';

/** Variant groups in the order the reader picks their options, by keyword. */
export type VariantGroupQueue<T> = Record<VariantGroupKind, T[]>;

/** The keyword of the group picked next: every `anyOf` group comes before the `oneOf` groups. */
export function nextVariantGroupKind<T>(queue: VariantGroupQueue<T>): VariantGroupKind | undefined {
  if (queue.anyOf.length > 0) return 'anyOf';
  return queue.oneOf.length > 0 ? 'oneOf' : undefined;
}

/**
 * The groups left after a pick from the first group of `kind`: the picked option's own groups of
 * that keyword come next, and its groups of the other keyword come after those already waiting.
 */
export function afterVariantPick<T>(
  queue: VariantGroupQueue<T>,
  kind: VariantGroupKind,
  option: VariantGroupQueue<T>,
): VariantGroupQueue<T> {
  const other = kind === 'anyOf' ? 'oneOf' : 'anyOf';
  return {
    [kind]: [...option[kind], ...queue[kind].slice(1)],
    [other]: [...queue[other], ...option[other]],
  } as VariantGroupQueue<T>;
}
