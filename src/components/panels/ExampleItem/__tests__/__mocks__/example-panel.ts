import { vi } from 'vitest';

import type { ExamplePanel } from '../../hooks.js';

/** Panel state with one JSON media type and no examples; override what a test needs. */
export function examplePanel(overrides: Partial<ExamplePanel> = {}): ExamplePanel {
  return {
    mediaTypes: ['application/json'],
    activeMediaType: 'application/json',
    selectMediaType: vi.fn(),
    content: undefined,
    schemaId: undefined,
    exampleIds: undefined,
    samplingSchemaId: undefined,
    variantSelection: undefined,
    samples: [{}],
    selectedIdx: 0,
    selectExample: vi.fn(),
    selectedExample: undefined,
    payload: {},
    responseCode: undefined,
    isMessageWithoutPayload: false,
    ...overrides,
  };
}
