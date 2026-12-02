import { describe, expect, it } from 'vitest';

import type { OpenAPIServer } from '../../../../types/openapi.js';

import {
  resolveDocumentServers,
  resolveOperationServers,
  toPanelServer,
  toServerEntry,
} from '../servers.js';

const document = {
  servers: [{ url: 'https://doc.example.com' }, { description: 'no url' }] as OpenAPIServer[],
};

describe('resolveOperationServers', () => {
  it('prefers the operation servers that have a url', () => {
    expect(resolveOperationServers([{ url: 'https://op.example.com' }], document)).toEqual([
      { url: 'https://op.example.com' },
    ]);
  });

  it('falls back to the document servers when the operation has none with a url', () => {
    expect(resolveOperationServers([], document)).toEqual([{ url: 'https://doc.example.com' }]);
    expect(resolveOperationServers(undefined, document)).toEqual([
      { url: 'https://doc.example.com' },
    ]);
  });

  it('does not modify its inputs', () => {
    const operationServers = [{ url: 'https://op.example.com' }];
    const result = resolveOperationServers(operationServers, document);
    expect(result).not.toBe(operationServers);
    expect(document.servers).toHaveLength(2);
  });
});

describe('resolveDocumentServers', () => {
  it('keeps only the document servers that have a url', () => {
    expect(resolveDocumentServers(document)).toEqual([{ url: 'https://doc.example.com' }]);
  });

  it('is empty for a document without servers', () => {
    expect(resolveDocumentServers({})).toEqual([]);
  });
});

describe('toPanelServer', () => {
  it('keeps only the default of each variable', () => {
    expect(
      toPanelServer({
        url: 'https://{region}.example.com',
        description: 'Main',
        variables: { region: { default: 'eu', enum: ['eu', 'us'], description: 'Region' } },
      }),
    ).toEqual({
      url: 'https://{region}.example.com',
      description: 'Main',
      variables: { region: { default: 'eu' } },
    });
  });

  it('omits empty variables', () => {
    expect(toPanelServer({ url: '/', variables: {} })).toEqual({ url: '/' });
  });
});

describe('toServerEntry', () => {
  it('keeps variables as default and enum and drops a parsed description', () => {
    expect(
      toServerEntry({
        url: 'https://{region}.example.com',
        name: 'Main',
        description: [{ type: 'paragraph' }] as unknown as string,
        variables: { region: { default: 'eu', enum: ['eu', 'us'], description: 'Region' } },
      }),
    ).toEqual({
      url: 'https://{region}.example.com',
      name: 'Main',
      variables: { region: { default: 'eu', enum: ['eu', 'us'] } },
    });
  });

  it('omits empty variables', () => {
    expect(toServerEntry({ url: '/', variables: {} })).toEqual({ url: '/' });
  });
});
