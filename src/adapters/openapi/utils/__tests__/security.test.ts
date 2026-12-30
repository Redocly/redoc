import { afterEach, describe, expect, it, vi } from 'vitest';

import { collectReportedErrors } from '../../../../telemetry/reportError.js';
import { securityRequirements } from '../security.js';

describe('securityRequirements', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns undefined when security is not a list', () => {
    expect(securityRequirements(undefined)).toBeUndefined();
    expect(securityRequirements({ oauth: [] })).toBeUndefined();
  });

  it('keeps a requirement with string scopes as written', () => {
    const requirement = { oauth: ['read', 'write'], apiKey: [] };
    expect(securityRequirements([requirement, null, 'oauth'])).toStrictEqual([requirement]);
    expect(securityRequirements([requirement])?.[0]).toBe(requirement);
  });

  it('drops a scope that is not a string and reports it once', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stop = collectReportedErrors();

    const requirements = securityRequirements([{ oauth: [null, 'read', 1], apiKey: [] }]);
    const reported = stop();

    expect(requirements).toStrictEqual([{ oauth: ['read'], apiKey: [] }]);
    expect(reported).toHaveLength(1);
    expect(reported[0].id).toBe('invalidValue');
    expect(reported[0].error).toBeInstanceOf(TypeError);
  });

  it('does not report a requirement it already cleaned', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const cleaned = securityRequirements([{ oauth: [null] }]);
    const stop = collectReportedErrors();

    expect(securityRequirements(cleaned)).toStrictEqual([{ oauth: [] }]);
    expect(stop()).toHaveLength(0);
  });
});
