import { describe, expect, it } from 'vitest';

import type { SecurityNode } from '../../types/content.js';
import type { SecuritySchemeEntry } from '../../types/store.js';

import { nodeTypes } from '../../types/common.js';
import { resolveSecurityRequirements } from '../security-requirements.js';

const store: Record<string, SecuritySchemeEntry> = {
  JWT: {
    id: 'JWT',
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'Token from the login call.',
  },
};

describe('resolveSecurityRequirements', () => {
  it('returns the schemes of an inline node as they are', () => {
    const node: SecurityNode = {
      nodeType: nodeTypes.SECURITY,
      requirements: [{ schemes: [{ name: 'userPassword', type: 'userPassword' }] }],
    };
    expect(resolveSecurityRequirements(node, store)).toBe(node.requirements);
  });

  it('reads each referenced scheme from the store, with the scopes of the reference', () => {
    const node: SecurityNode = {
      nodeType: nodeTypes.SECURITY_REFS,
      requirements: [{ schemes: [{ id: 'JWT', scopes: ['read'] }] }],
    };
    expect(resolveSecurityRequirements(node, store)).toEqual([
      {
        schemes: [
          {
            name: 'JWT',
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
            description: 'Token from the login call.',
            scopes: ['read'],
          },
        ],
      },
    ]);
  });

  it('drops a reference without a store entry and a requirement left empty', () => {
    const node: SecurityNode = {
      nodeType: nodeTypes.SECURITY_REFS,
      requirements: [
        { schemes: [{ id: 'JWT' }, { id: 'missing' }] },
        { schemes: [{ id: 'missing' }] },
      ],
    };
    expect(resolveSecurityRequirements(node, store)).toEqual([
      { schemes: [expect.objectContaining({ name: 'JWT' })] },
    ]);
  });

  it('keeps the name and scopes of each reference when there is no store', () => {
    const node: SecurityNode = {
      nodeType: nodeTypes.SECURITY_REFS,
      requirements: [{ schemes: [{ id: 'JWT', scopes: ['read'] }] }],
    };
    expect(resolveSecurityRequirements(node, undefined)).toEqual([
      { schemes: [{ name: 'JWT', scopes: ['read'] }] },
    ]);
  });
});
