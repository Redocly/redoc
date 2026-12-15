import type { OpenAPIExample } from '../../types/openapi.js';

import { isRecord, resolveRef } from '../helpers.js';
import { nestedRbacScope, readRbacScope, splitRbacSection, type RbacScope } from '../rbac.js';
import { localRefPath } from '../../utils/refPointer.js';

export type NamedOpenApiExample = {
  name: string;
  example: OpenAPIExample;
  rbac: RbacScope | undefined;
  componentId: string | undefined;
};

export function namedOpenApiExamples(
  examples: unknown,
  doc: Record<string, unknown>,
): NamedOpenApiExample[] {
  if (!examples || typeof examples !== 'object') return [];
  const { sectionRbac, entries } = splitRbacSection(examples as Record<string, unknown>);
  const componentsRbac = readRbacScope(isRecord(doc.components) ? doc.components.examples : {});
  const named: NamedOpenApiExample[] = [];
  for (const [name, raw] of entries) {
    if (!isRecord(raw)) continue;
    const example = resolveRef<OpenAPIExample>(doc, raw) ?? raw;
    const path = typeof raw.$ref === 'string' ? localRefPath(raw.$ref) : undefined;
    const componentId =
      path?.length === 3 && path[0] === 'components' && path[1] === 'examples'
        ? `components/examples/${path[2]}`
        : undefined;
    const targetRbac = componentId
      ? nestedRbacScope(componentsRbac, readRbacScope(example))
      : readRbacScope(example);
    const ownRbac =
      typeof raw.$ref === 'string'
        ? nestedRbacScope(readRbacScope(raw), targetRbac)
        : readRbacScope(raw);
    named.push({ name, example, rbac: nestedRbacScope(sectionRbac, ownRbac), componentId });
  }
  return named;
}
