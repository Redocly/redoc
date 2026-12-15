export const MAX_INLINE = 72;

/**
 * A bracketed list kept on one line when every item is single-line and short, otherwise one item
 * per line at `indent + unit`. Items are rendered for the deeper indent already.
 */
export function bracket(
  open: string,
  items: string[],
  close: string,
  indent: string,
  unit: string,
  pad = '',
): string {
  if (items.length === 0) return `${open}${close}`;
  const inline = `${open}${pad}${items.join(', ')}${pad}${close}`;
  if (inline.length <= MAX_INLINE && !inline.includes('\n')) return inline;
  return `${open}\n${items.map((item) => `${indent}${unit}${item},`).join('\n')}\n${indent}${close}`;
}

/** An integer literal; 64-bit values arrive as strings and keep every digit. */
export function integerLiteral(value: string | number | boolean): string {
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value).toString();
  return String(Math.trunc(Number(value)) || 0);
}

/** Decoded base64, or the input when it is not base64. */
export function decodeBase64(value: string): string {
  try {
    return atob(value);
  } catch {
    return value;
  }
}

/** RFC 3339 to Unix seconds; 0 when it does not parse. */
export function timestampSeconds(value: unknown): number {
  const millis = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(millis) ? 0 : Math.floor(millis / 1000);
}

/** proto3 JSON duration (`"1.5s"`) to seconds and nanos. */
export function durationParts(value: unknown): { seconds: number; nanos: number } {
  const total = typeof value === 'string' ? Number.parseFloat(value) : Number.NaN;
  if (Number.isNaN(total)) return { seconds: 0, nanos: 0 };
  const seconds = Math.trunc(total);
  return { seconds, nanos: Math.round((total - seconds) * 1e9) };
}

export function fieldMaskPaths(value: unknown): string[] {
  return typeof value === 'string' && value ? value.split(',') : [];
}
