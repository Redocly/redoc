import type { OpenAPIDefinition } from '../../../types/openapi.js';

import { isRbacKey } from '../../rbac.js';
import { isRecord } from '../../../utils/is-record.js';

/** Tag name → names of the component schemas under that tag, once each, in declaration order. */
export function indexSchemaNamesByTag(
  document: OpenAPIDefinition,
  schemaDefinitionsTagName: string | undefined,
): Map<string, string[]> {
  const index = new Map<string, string[]>();
  const schemas = document.components?.schemas;
  if (!schemas) return index;

  const defaultTags = schemaDefinitionsTagName ? [schemaDefinitionsTagName] : [];

  for (const [schemaName, schema] of Object.entries<unknown>(schemas)) {
    if (isRbacKey(schemaName) || !isRecord(schema)) continue;
    const xTags: unknown = schema['x-tags'];
    const schemaTags: unknown[] = Array.isArray(xTags) && xTags.length ? xTags : defaultTags;
    for (const tag of new Set(schemaTags)) {
      if (typeof tag !== 'string') continue;
      const names = index.get(tag);
      if (names) names.push(schemaName);
      else index.set(tag, [schemaName]);
    }
  }

  return index;
}
