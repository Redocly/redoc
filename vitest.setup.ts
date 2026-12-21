import * as matchers from '@testing-library/jest-dom/matchers';
import { randomUUID } from 'node:crypto';
import { styleSheetSerializer } from 'jest-styled-components/serializer';
import { vi, expect } from 'vitest';

import yamlSnapshotSerializer from './src/adapters/__tests__/snapshot-serializer.js';

expect.extend(matchers);
expect.addSnapshotSerializer(styleSheetSerializer);
expect.addSnapshotSerializer(yamlSnapshotSerializer);

global.fetch = vi.fn(() =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({}),
    text: () => Promise.resolve(''),
    headers: new Headers(),
  } as Response),
);

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Tests that declare the node environment have no window.
if (typeof window !== 'undefined') {
  window.scrollTo = vi.fn();
  window.crypto.randomUUID = randomUUID;
}
global.structuredClone = (val) => JSON.parse(JSON.stringify(val));
