import type { OpenApiResolver, OpenApiStoreContext } from '../../types/openapi.js';

import { createStoreContext, isRecord, resolveRef } from '../helpers.js';
import { nestedRbacScope, rbacProp, readRbacScope } from '../rbac.js';

/** A store context for an OpenAPI document whose resolver hides the schemas named in `ignoreNamedSchemas`. */
export function createOpenApiStoreContext(
  document: Record<string, unknown>,
  ignoreNamedSchemas?: ReadonlySet<string>,
): OpenApiStoreContext {
  return {
    ...createStoreContext(document),
    resolver: createOpenApiResolver(document, ignoreNamedSchemas),
    componentExampleOf: new WeakMap(),
  };
}

const SCHEMA_REF = /^#\/components\/schemas\/([^/]+)$/;

export function createOpenApiResolver(
  document: Record<string, unknown>,
  hidden: ReadonlySet<string> = new Set(),
): OpenApiResolver {
  const hiddenName = (ref: unknown): string | undefined => {
    if (hidden.size === 0 || typeof ref !== 'string') return undefined;
    const name = SCHEMA_REF.exec(ref)?.[1];
    return name !== undefined && hidden.has(name) ? name : undefined;
  };

  const hide = (value: unknown): unknown => {
    if (hidden.size === 0) return value;
    if (Array.isArray(value)) return value.map(hide);
    if (!isRecord(value)) return value;
    if (typeof value.$ref === 'string') {
      const name = hiddenName(value.$ref);
      return name === undefined ? value : { type: 'object', title: name };
    }
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) out[key] = hide(child);
    return out;
  };

  return {
    schema(value) {
      if (!isRecord(value)) return undefined;
      const name = hiddenName(value.$ref);
      if (name !== undefined) return { type: 'object', title: name };
      return hide(resolveRef<Record<string, unknown>>(document, value) ?? value) as Record<
        string,
        unknown
      >;
    },
    parameter(value) {
      const { $ref, ...siblings } = value;
      const target = resolveRef<Record<string, unknown>>(document, value) ?? value;
      if (typeof $ref !== 'string') return hide(target) as Record<string, unknown>;
      const scope = nestedRbacScope(readRbacScope(siblings), readRbacScope(target));
      return hide({ ...target, ...siblings, ...rbacProp(scope) }) as Record<string, unknown>;
    },
  };
}
