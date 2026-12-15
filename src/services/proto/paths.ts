export function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

/** `base` and `path` joined, or `undefined` when the result leaves the root or has a backslash. */
export function joinPath(base: string, path: string): string | undefined {
  const joined = `${base}/${path}`;
  if (joined.includes('\\')) return undefined;
  const segments: string[] = [];
  for (const segment of joined.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment !== '..') {
      segments.push(segment);
    } else if (segments.pop() === undefined) {
      return undefined;
    }
  }
  return segments.join('/');
}
