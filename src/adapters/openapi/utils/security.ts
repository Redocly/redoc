import type { SecurityRefsNode } from '../../../types/content.js';
import type { OpenAPISecurityRequirement } from '../../../types/openapi.js';

import { reportError } from '../../../telemetry/reportError.js';
import { nodeTypes } from '../../../types/common.js';
import { isRecord } from '../../../utils/is-record.js';
import { rbacProp, type RbacScope } from '../../rbac.js';

/** The object entries of a `security` list, their scope lists holding only strings; `undefined` when `security` is not an array. */
export function securityRequirements(security: unknown): OpenAPISecurityRequirement[] | undefined {
  return Array.isArray(security)
    ? security.filter(isSecurityRequirement).map(withStringScopes)
    : undefined;
}

function isSecurityRequirement(value: unknown): value is OpenAPISecurityRequirement {
  return isRecord(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function withStringScopes(requirement: OpenAPISecurityRequirement): OpenAPISecurityRequirement {
  const invalid = Object.keys(requirement).filter((name) => {
    const scopes: unknown = requirement[name];
    return Array.isArray(scopes) && !scopes.every(isString);
  });
  if (invalid.length === 0) return requirement;

  reportError(
    'invalidValue',
    new TypeError('Each security scope must be a string'),
    `Skipped the invalid scopes of the security requirement "${invalid.join('", "')}"`,
  );
  const cleaned: OpenAPISecurityRequirement = { ...requirement };
  for (const name of invalid) cleaned[name] = requirement[name].filter(isString);
  return cleaned;
}

export function securityRefsNode(
  security: unknown,
  rbacOf?: (schemeName: string) => RbacScope | undefined,
): SecurityRefsNode | undefined {
  const requirements = (securityRequirements(security) ?? []).flatMap((requirement) => {
    const schemes = Object.entries(requirement)
      .filter(([name]) => name)
      .map(([name, scopes]) =>
        Object.assign(
          { id: name, scopes: Array.isArray(scopes) ? scopes : undefined },
          rbacProp(rbacOf?.(name)),
        ),
      );
    return schemes.length > 0 ? [{ schemes }] : [];
  });
  return requirements.length > 0 ? { nodeType: nodeTypes.SECURITY_REFS, requirements } : undefined;
}
