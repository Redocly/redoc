/** True for a string with NUL: a binary file that a bundler read as UTF-8 text. */
export function isBinaryReadAsText(value: unknown): boolean {
  return typeof value === 'string' && value.includes('\0');
}
