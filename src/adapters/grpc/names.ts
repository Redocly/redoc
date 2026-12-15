/** Names in the entry file's package drop the package prefix; others keep their full name. */
export function displayName(fullName: string, entryPackage: string | undefined): string {
  const prefix = entryPackage ? `${entryPackage}.` : '';
  return prefix && fullName.startsWith(prefix) ? fullName.slice(prefix.length) : fullName;
}
