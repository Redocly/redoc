import type {
  SecurityNode,
  SecurityRequirementDetail,
  SecuritySchemeDetail,
  SecuritySchemeRef,
} from '../types/content.js';
import type { SecuritySchemeEntry } from '../types/store.js';

import { nodeTypes } from '../types/common.js';
import { rbacFrom } from '../adapters/rbac.js';
import { normalizeScopes } from './security-scope.js';

/**
 * The requirements of a security node with each scheme in full. A reference takes its details from
 * its `securitySchemeStore` entry and is dropped when there is none, and so is a requirement left
 * empty. Without a store, a reference keeps only its name and scopes.
 */
export function resolveSecurityRequirements(
  node: SecurityNode,
  securitySchemeStore: Record<string, SecuritySchemeEntry> | undefined,
): SecurityRequirementDetail[] {
  if (node.nodeType === nodeTypes.SECURITY) return node.requirements;
  return node.requirements.flatMap(({ schemes }) => {
    const details = schemes.flatMap((ref) => {
      if (!securitySchemeStore) return [{ name: ref.id, scopes: ref.scopes, ...rbacFrom(ref) }];
      const entry = securitySchemeStore[ref.id];
      return entry ? [toDetail(ref, entry)] : [];
    });
    return details.length > 0 ? [{ schemes: details }] : [];
  });
}

export function acceptedScopes(
  scheme: SecuritySchemeDetail,
  requirements: SecurityRequirementDetail[],
): string[] {
  return requirements
    .flatMap(({ schemes }) => schemes)
    .filter((other) => isSameScheme(other, scheme))
    .flatMap(({ scopes }) => normalizeScopes(scopes));
}

export function isSameScheme(
  { scopes: _scopes, ...scheme }: SecuritySchemeDetail,
  { scopes: _otherScopes, ...other }: SecuritySchemeDetail,
): boolean {
  return JSON.stringify(scheme) === JSON.stringify(other);
}

function toDetail(ref: SecuritySchemeRef, entry: SecuritySchemeEntry): SecuritySchemeDetail {
  return {
    name: entry.id,
    type: entry.type,
    scheme: entry.scheme,
    bearerFormat: entry.bearerFormat,
    in: entry.in,
    paramName: entry.paramName,
    scopes: ref.scopes,
    description: entry.description,
    openIdConnectUrl: entry.openIdConnectUrl,
    oauth2MetadataUrl: entry.oauth2MetadataUrl,
    flows: entry.flows,
    deprecated: entry.deprecated,
    ...rbacFrom(ref),
  };
}
