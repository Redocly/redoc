import { DEFAULT_TAG_SLUG } from '../../../constants/openapi.js';
import { asString, sanitizeItemId } from '../../../utils/string.js';
import { normalizePath, joinWithSeparator } from '../../../utils/url.js';

type OperationSlugSource = {
  pointer: string;
  pathName: string;
  httpVerb: string;
  operationId?: string;
  tags: string[];
};

export function getOperationSlug(operation: OperationSlugSource, basePath: string): string {
  const isUntaggedOperation = operation.tags?.length === 1 && operation.tags[0] === '';
  const rawOperationId = asString(operation.operationId);
  const operationIdSlug = rawOperationId && sanitizeItemId(rawOperationId);
  const resolvedOperationId = operationIdSlug
    ? isUntaggedOperation
      ? joinWithSeparator(DEFAULT_TAG_SLUG, operationIdSlug)
      : operationIdSlug
    : sanitizeItemId(pointerToId(operation.pointer));

  const operationId =
    resolvedOperationId || sanitizeItemId(`${operation.httpVerb}${operation.pathName}`);

  return normalizePath(joinWithSeparator(basePath, operationId.toLowerCase()));
}

/**
 * The slug of each operation listed under one `basePath`. Operations whose ids differ but give
 * the same slug (`getItems` and `GetItems`) get `-1`, `-2` in spec order, skipping a suffix that is
 * the plain slug of another operation; operations that repeat the same id share one slug.
 */
export function getUniqueOperationSlugs(
  operations: OperationSlugSource[],
  basePath: string,
): Map<OperationSlugSource, string> {
  const baseSlugs = new Map(operations.map((op) => [op, getOperationSlug(op, basePath)]));
  const reservedSlugs = new Set(baseSlugs.values());
  const idBySlug = new Map<string, string | undefined>();
  const slugs = new Map<OperationSlugSource, string>();

  for (const [operation, baseSlug] of baseSlugs) {
    const id = asString(operation.operationId) ?? operation.pointer;
    const isFree = (slug: string) =>
      idBySlug.has(slug)
        ? idBySlug.get(slug) === id
        : slug === baseSlug || !reservedSlugs.has(slug);
    let slug = baseSlug;
    for (let duplicate = 1; !isFree(slug); duplicate++) {
      slug = `${baseSlug}-${duplicate}`;
    }
    idBySlug.set(slug, id);
    slugs.set(operation, slug);
  }

  return slugs;
}

function pointerToId(pointer: string | undefined): string {
  if (!pointer) return '';
  return pointer.startsWith('/') ? pointer.slice(1) : pointer;
}
