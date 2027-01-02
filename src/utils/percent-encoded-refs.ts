import { isRecord } from './is-record.js';
import { decodeJsonPointerSegment, encodeJsonPointerSegment } from './refPointer.js';
import { tryDecodeURIComponent } from './string.js';

/**
 * The percent-encoded local references of `document`, each with its decoded form
 * (`#/paths/~1pets~1%7Bid%7D` → `#/paths/~1pets~1{id}`). A reference that resolves as it is
 * written, or that does not resolve when decoded, is left out. So is one to a name with a `%`:
 * the sample generator decodes references itself and would decode it twice.
 */
export function percentEncodedRefs(document: object): Map<string, string> {
  const decodedRefs = new Map<string, string>();
  const checked = new Set<string>();
  visitRefs(document, (ref) => {
    if (!ref.startsWith('#/') || !ref.includes('%') || checked.has(ref)) return;
    checked.add(ref);
    const segments = ref.slice('#/'.length).split('/');
    const decoded = segments.map((segment) =>
      decodeJsonPointerSegment(tryDecodeURIComponent(segment)),
    );
    if (decoded.some((segment) => segment.includes('%'))) return;
    if (hasPath(document, segments.map(decodeJsonPointerSegment)) || !hasPath(document, decoded)) {
      return;
    }
    decodedRefs.set(ref, `#/${decoded.map(encodeJsonPointerSegment).join('/')}`);
  });
  return decodedRefs;
}

/** Changes `document`: each reference that is a key of `refs` becomes its value. */
export function replaceRefs(document: object, refs: ReadonlyMap<string, string>): void {
  visitRefs(document, (ref, holder, key) => {
    const replacement = refs.get(ref);
    if (replacement !== undefined) holder[key] = replacement;
  });
}

function hasPath(document: object, path: string[]): boolean {
  let current: unknown = document;
  for (const key of path) {
    if (!current || typeof current !== 'object' || !Object.hasOwn(current, key)) return false;
    current = (current as Record<string, unknown>)[key];
  }
  return true;
}

/** Calls `onRef` with each `$ref` and each discriminator mapping in `root`. */
function visitRefs(
  root: object,
  onRef: (ref: string, holder: Record<string, unknown>, key: string) => void,
): void {
  const seen = new Set<object>([root]);
  const stack: object[] = [root];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (isRecord(node)) {
      if (typeof node.$ref === 'string') onRef(node.$ref, node, '$ref');
      const { discriminator } = node;
      if (isRecord(discriminator)) {
        const { mapping, defaultMapping } = discriminator;
        if (isRecord(mapping)) {
          for (const [value, ref] of Object.entries(mapping)) {
            if (typeof ref === 'string') onRef(ref, mapping, value);
          }
        }
        if (typeof defaultMapping === 'string') {
          onRef(defaultMapping, discriminator, 'defaultMapping');
        }
      }
    }
    for (const child of Object.values(node)) {
      if (!child || typeof child !== 'object' || seen.has(child)) continue;
      seen.add(child);
      stack.push(child);
    }
  }
}
