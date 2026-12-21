import type { MarkdownAdapter, MarkdownRenderer } from '../../contexts/markdownAdapter.js';
import type { MarkdocOptions } from '../../types/options.js';
import type { MarkdownSanitizeOptions } from '../../adapters/utils/markdoc.js';

import { buildMarkdocOptions } from './buildMarkdocOptions.js';
import { markdocParser } from './markdocParser.js';
import { createMarkdocRenderer } from './markdocRenderer.js';
import { withSanitizedHtmlTags } from './sanitizeHtmlTag.js';

function shouldSanitizeHtml(options?: MarkdownSanitizeOptions): boolean {
  return Boolean(options?.sanitize);
}

/**
 * The default Markdoc-backed {@link MarkdownAdapter}, used by the standalone build.
 * - `parse`: a raw markdown string (a lazily-rendered schema description) is parsed with Markdoc;
 *   an already-parsed AST (item descriptions parsed at build) passes straight through to `render`,
 *   which revives it.
 * - `render`: merges the host's `markdocOptions` with api-docs' built-in tags/nodes/components,
 *   wraps `html` (and `json-schema`, if present) with the sanitizer when `sanitize` is enabled in
 *   `sanitizeOptions` or in the options `render` receives, then transforms + renders the AST (see
 *   `buildMarkdocOptions` / `createMarkdocRenderer`).
 */
export function createMarkdocAdapter(
  markdocOptions?: Partial<MarkdocOptions>,
  sanitizeOptions?: MarkdownSanitizeOptions,
): MarkdownAdapter {
  const base = buildMarkdocOptions(markdocOptions);
  const renderUnsanitized = createMarkdocRenderer(base);
  let renderSanitized: MarkdownRenderer | undefined;
  return {
    parse: (source) =>
      typeof source === 'string' ? markdocParser(source, sanitizeOptions) : source,
    render: (parsed, options) => {
      if (!shouldSanitizeHtml(sanitizeOptions) && !shouldSanitizeHtml(options)) {
        return renderUnsanitized(parsed);
      }
      renderSanitized ??= createMarkdocRenderer({
        ...base,
        tags: withSanitizedHtmlTags(base.tags),
      });
      return renderSanitized(parsed);
    },
  };
}
