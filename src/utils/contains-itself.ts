const results = new WeakMap<object, boolean>();

/**
 * Whether `root` reaches an object that contains itself, as the output of a dereferencing parser
 * does for a recursive `$ref`. An object at two places without a cycle does not count, nor does a
 * cycle through an `x-` extension. `false` for a value that is not an object. The answer is kept
 * per `root`, which must not change afterwards.
 */
export function containsItself(root: unknown): boolean {
  if (!root || typeof root !== 'object') return false;
  const known = results.get(root);
  if (known !== undefined) return known;
  const result = hasCycle(root);
  results.set(root, result);
  return result;
}

function hasCycle(root: object): boolean {
  const isOpen = new Map<object, boolean>();
  const propertyMaps = new Set<object>();
  const stack = [root];
  for (let node = stack.at(-1); node; node = stack.at(-1)) {
    if (isOpen.has(node)) {
      isOpen.set(node, false);
      stack.pop();
      continue;
    }
    isOpen.set(node, true);
    const isPropertyMap = propertyMaps.has(node);
    for (const key in node) {
      const child: unknown = node[key as keyof typeof node];
      if (!child || typeof child !== 'object') continue;
      if (key.startsWith('x-') && !isPropertyMap) continue;
      const isChildOpen = isOpen.get(child);
      if (isChildOpen) return true;
      if (isChildOpen === false) continue;
      if (key === 'properties' && !isPropertyMap) propertyMaps.add(child);
      stack.push(child);
    }
  }
  return false;
}
