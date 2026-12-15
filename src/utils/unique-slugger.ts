import { safeSlugify, sanitizeItemId } from './string.js';
import { joinWithSeparator } from './url.js';

export type UniqueSlugger = (name: string, parentSlug?: string, key?: string) => string;

const toSegment = (name: string): string => sanitizeItemId(safeSlugify(name));

export function createUniqueSlugger(knownNames: Iterable<string> = []): UniqueSlugger {
  const slugByKey = new Map<string, string>();
  const takenSlugs = new Set<string>();
  const knownSegments = new Map(Array.from(knownNames, (name) => [name, toSegment(name)]));
  const reservedSegments = new Set(knownSegments.values());
  const nextDuplicate = new Map<string, number>();

  return (name: string, parentSlug = '', key = name): string => {
    const slugKey = `${parentSlug}\0${key}`;
    const assigned = slugByKey.get(slugKey);
    if (assigned !== undefined) return assigned;

    const segment = knownSegments.get(name) ?? toSegment(name);
    const baseSlug = joinWithSeparator(parentSlug, segment);
    let slug = baseSlug;
    let duplicate = nextDuplicate.get(baseSlug) ?? 1;
    while (takenSlugs.has(slug)) {
      if (!reservedSegments.has(`${segment}-${duplicate}`)) slug = `${baseSlug}-${duplicate}`;
      duplicate++;
    }
    nextDuplicate.set(baseSlug, duplicate);
    takenSlugs.add(slug);
    slugByKey.set(slugKey, slug);
    return slug;
  };
}
