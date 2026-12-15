import type { MarkdocOptions } from '../../types/options.js';

import { CodeBlock } from '@redocly/theme/components/CodeBlock/CodeBlock';

import { apiDocsMarkdocComponents } from './apiDocsMarkdocComponents.js';
import { apiDocsMarkdocNodes, apiDocsMarkdocTags, fenceNode } from './defaultMarkdocConfig.js';

const FALLBACK_COMPONENTS = { HtmlScript: () => null, CodeBlock };

const DEFAULT_MARKDOC_OPTIONS = {
  tags: apiDocsMarkdocTags,
  nodes: { fence: fenceNode, ...apiDocsMarkdocNodes },
  components: apiDocsMarkdocComponents,
};

/**
 * Merge a host's markdoc options with api-docs' built-in tags/nodes/components (schemaDefinition,
 * heading, MCP, code fences). This pulls in the Markdoc runtime (via `defaultMarkdocConfig`), so it
 * lives here — out of `withStoreProvider`/the shared component tree — and is reached only by the standalone
 * Markdoc adapter. That keeps the Markdoc runtime out of embedder client bundles that supply their
 * own renderer.
 */
export function buildMarkdocOptions(propsMarkdocOptions?: Partial<MarkdocOptions>): MarkdocOptions {
  return {
    ...propsMarkdocOptions,
    ...DEFAULT_MARKDOC_OPTIONS,
    components: {
      ...FALLBACK_COMPONENTS,
      ...propsMarkdocOptions?.components,
      ...DEFAULT_MARKDOC_OPTIONS.components,
    },
    tags: {
      ...DEFAULT_MARKDOC_OPTIONS.tags,
      ...propsMarkdocOptions?.tags,
    },
    nodes: {
      ...DEFAULT_MARKDOC_OPTIONS.nodes,
      ...propsMarkdocOptions?.nodes,
      // api-docs always owns the heading transform (anchor ids); keep it after the host spread.
      heading: apiDocsMarkdocNodes.heading,
    },
  };
}
