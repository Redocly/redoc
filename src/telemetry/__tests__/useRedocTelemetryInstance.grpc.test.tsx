import { createElement } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';

import type { ReactNode } from 'react';

const sendMock = vi.fn();

vi.mock('@redocly/redoc-opentelemetry', () => ({
  Telemetry: class Telemetry {
    otelClient = {};
    tracer = { traceStep: () => undefined };
    init(): void {}
    updateCloudEventData(): void {}
    send(event: unknown, data?: unknown): void {
      sendMock(event, data);
    }
  },
}));

import { useRedocTelemetryInstance } from '../useRedocTelemetryInstance.js';
import { globalOptionsAtom } from '../../jotai/store.js';
import { normalizeOptions } from '../../options/normalizeOptions.js';

describe('useRedocTelemetryInstance on a gRPC page', () => {
  it('sends grpc as the specType of a page view', () => {
    const store = createStore();
    store.set(globalOptionsAtom, normalizeOptions({ specType: 'grpc' }));
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(JotaiProvider, { store }, children);

    const { result } = renderHook(() => useRedocTelemetryInstance(), { wrapper });
    result.current.send('com.redocly.page.viewed', [
      {
        id: '/grpc',
        object: 'page',
        uri: '/grpc',
        layout: 'three-panel',
        kind: 'item',
        via: 'load',
      },
    ]);

    expect(sendMock).toHaveBeenCalledWith(
      'com.redocly.page.viewed',
      expect.arrayContaining([expect.objectContaining({ specType: 'grpc' })]),
    );
  });
});
