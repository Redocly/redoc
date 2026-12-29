import slugify from 'slugify';

/** Spec values are untrusted: keep truthy scalars, drop objects, arrays and nullish. */
export function asString(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

let graphemeSegmenter: Intl.Segmenter | undefined;

export function strikethroughText(text: string): string {
  // Segment by grapheme so surrogate pairs, combining marks and emoji
  // sequences stay intact instead of getting a mark between their parts.
  graphemeSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return [...graphemeSegmenter.segment(text)]
    .map(({ segment }) => segment + '\u0335')
    .join('');
}

/** A spec name or id as a URL path segment: lowercased, `#` becomes `_` so no part of it lands in
 *  the fragment, and `\` becomes `%5C`. */
export function sanitizeItemId(id: string): string {
  return encodeBackSlashes(id.replace(/#/g, '_').toLowerCase());
}

export function encodeBackSlashes(str: string): string {
  return str.replace(/\\/g, '%5C');
}

const LONE_PERCENT_RE = /%(?![0-9a-f]{2})/gi;

export function tryDecodeURIComponent(str: string): string {
  try {
    return decodeURIComponent(str.replace(LONE_PERCENT_RE, '%25'));
  } catch {
    return str;
  }
}

/**
 * slugify() returns empty string when failed to slugify.
 * so try to return minimum slugified-string with failed one which keeps original value
 * the regex codes are referenced with https://gist.github.com/mathewbyrne/1280286
 */
export function safeSlugify(value: string): string {
  return (
    slugify(value) ||
    value
      .toString()
      .toLowerCase()
      .replace(/\s+/g, '-') // Replace spaces with -
      .replace(/&/g, '-and-') // Replace & with 'and'
      .replace(/--+/g, '-') // Replace multiple - with single -
      .replace(/^-+/, '') // Trim - from start of text
      .replace(/(?<!-)-+$/, '')
  ); // Trim - from end of text
}

/** Slugify a Markdown heading text into a section segment, keeping its Unicode letters. */
export function slugifyHeading(value: string): string {
  // A variation selector is a mark that would outlive the emoji it styles.
  const text = value
    .normalize('NFC')
    .replace(/\p{Variation_Selector}/gu, '')
    .trim();
  // Keeps Unicode letters, such as Japanese or Korean, that `slugify` would otherwise drop.
  return (
    slugify(text, { remove: /[^\p{L}\p{Mn}\p{Mc}\p{Nd}\s$*_+~.()'"!\-:@]+/gu }) || safeSlugify(text)
  );
}

export function safeJsonParse<T = unknown>(str: string, fallback: T = {} as T): T {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function getFileExtension(value: string): string {
  const parts = value.split('.');
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : 'file';
}

export function transformStringToTelemetryId(...args: string[]): string {
  return args.join('_').replaceAll(' ', '_').replaceAll('.', '_').toLowerCase();
}
