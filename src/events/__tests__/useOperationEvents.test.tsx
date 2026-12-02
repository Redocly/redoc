import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createStore, Provider } from 'jotai';

import type { ReactNode } from 'react';
import type { Events } from '../../types/events.js';
import type { EventOperation } from '../useOperationEvents.js';

import { TelemetryContext } from '../../contexts/telemetry.js';
import { globalOptionsAtom } from '../../jotai/store.js';
import { options } from '../../components/__tests__/harness.js';
import { useOperationEvents } from '../useOperationEvents.js';

type MockTelemetry = {
  sendCopyCodeSnippetClickedMessage: ReturnType<typeof vi.fn>;
  sendSwitchServersClickedMessage: ReturnType<typeof vi.fn>;
};

const OPERATION: EventOperation = { method: 'POST', path: '/pets', summary: 'Add a pet' };
const OPERATION_FIELDS = {
  operationId: 'POST:/pets',
  operationPath: '/pets',
  operationHttpVerb: 'POST',
  operationSummary: 'Add a pet',
};

let telemetry: MockTelemetry;

beforeEach(() => {
  telemetry = {
    sendCopyCodeSnippetClickedMessage: vi.fn(),
    sendSwitchServersClickedMessage: vi.fn(),
  };
});

function renderEvents(operation: EventOperation | undefined, events: Events = {}) {
  const store = createStore();
  store.set(globalOptionsAtom, options('openapi', { events }));
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <Provider store={store}>
        <TelemetryContext.Provider value={telemetry as never}>{children}</TelemetryContext.Provider>
      </Provider>
    );
  }
  return renderHook(({ op }: { op: EventOperation | undefined }) => useOperationEvents(op), {
    wrapper: Wrapper,
    initialProps: { op: operation },
  });
}

describe('useOperationEvents', () => {
  it('sends a copied sample to the host and to telemetry', () => {
    const codeSamplesCopy = vi.fn();
    const { result } = renderEvents(OPERATION, { codeSamplesCopy });

    result.current.sampleCopied({
      type: 'response',
      lang: 'xml',
      mediaType: 'application/xml',
      exampleId: 'cat',
    });

    expect(codeSamplesCopy).toHaveBeenCalledExactlyOnceWith({
      eventType: 'CodeSampleCopied',
      resource: 'Redocly_CodeSample',
      action: 'CodeSampleCopied',
      ...OPERATION_FIELDS,
      type: 'response',
      lang: 'xml',
      label: '',
      exampleMimeType: 'application/xml',
      exampleId: 'cat',
    });
    expect(telemetry.sendCopyCodeSnippetClickedMessage).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ snippetType: 'response', language: 'xml' }),
    ]);
  });

  it('sends a callback copy to the host as a callback and to telemetry as a response', () => {
    const codeSamplesCopy = vi.fn();
    const { result } = renderEvents(OPERATION, { codeSamplesCopy });

    result.current.sampleCopied({ type: 'callback', lang: 'json' });

    expect(codeSamplesCopy.mock.calls[0][0]).toMatchObject({ type: 'callback' });
    expect(telemetry.sendCopyCodeSnippetClickedMessage).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ snippetType: 'response' }),
    ]);
  });

  it('sends a spec-authored sample language to the host as written', () => {
    const codeSamplesCopy = vi.fn();
    const { result } = renderEvents(OPERATION, { codeSamplesCopy });

    result.current.sampleCopied({ type: 'request', lang: 'Acme Payments SDK' });

    expect(codeSamplesCopy.mock.calls[0][0]).toMatchObject({ lang: 'Acme Payments SDK' });
  });

  it('names an operation without a summary by its method and path', () => {
    const codeSamplesLanguageSwitch = vi.fn();
    const { result } = renderEvents(
      { method: 'POST', path: '/pets' },
      { codeSamplesLanguageSwitch },
    );

    result.current.languageSwitched({ lang: 'python', label: '' });

    expect(codeSamplesLanguageSwitch).toHaveBeenCalledExactlyOnceWith({
      eventType: 'CodeSampleLanguageSwitched',
      resource: 'Redocly_CodeSample',
      action: 'LanguageSwitched',
      ...OPERATION_FIELDS,
      operationSummary: 'POST /pets',
      lang: 'python',
      label: 'python',
    });
  });

  it('sends a server switch to the host and to telemetry', () => {
    const targetServerSwitch = vi.fn();
    const { result } = renderEvents(OPERATION, { targetServerSwitch });

    result.current.serverSwitched({ url: 'https://api.example.com', index: 1, total: 2 });

    expect(targetServerSwitch).toHaveBeenCalledExactlyOnceWith({
      eventType: 'TargetServerSwitched',
      resource: 'Redocly_CodeSample',
      action: 'TargetServerSwitched',
      ...OPERATION_FIELDS,
      serverUrl: 'https://api.example.com',
    });
    expect(telemetry.sendSwitchServersClickedMessage.mock.calls[0][0][0]).toMatchObject({
      index: 1,
      total: 2,
      protocol: 'https',
    });
  });

  it('sends only telemetry when no operation is given', () => {
    const codeSamplesCopy = vi.fn();
    const targetServerSwitch = vi.fn();
    const { result } = renderEvents(undefined, { codeSamplesCopy, targetServerSwitch });

    result.current.sampleCopied({ type: 'request', lang: 'graphql' });
    result.current.serverSwitched({ url: 'https://api.example.com', index: 0, total: 2 });

    expect(codeSamplesCopy).not.toHaveBeenCalled();
    expect(targetServerSwitch).not.toHaveBeenCalled();
    expect(telemetry.sendCopyCodeSnippetClickedMessage).toHaveBeenCalledTimes(1);
    expect(telemetry.sendSwitchServersClickedMessage).toHaveBeenCalledTimes(1);
  });

  it('does not throw when the host registers no callbacks', () => {
    const { result } = renderEvents(OPERATION);

    expect(() => {
      result.current.sampleCopied({ type: 'request' });
      result.current.languageSwitched({ lang: 'curl', label: 'cURL' });
      result.current.serverSwitched({ url: 'https://api.example.com', index: 0, total: 2 });
    }).not.toThrow();
  });

  it('returns the same object across renders while the operation is unchanged', () => {
    const { result, rerender } = renderEvents(OPERATION);
    const first = result.current;

    rerender({ op: { ...OPERATION } });
    expect(result.current).toBe(first);

    rerender({ op: { ...OPERATION, summary: 'Create a pet' } });
    expect(result.current).not.toBe(first);
  });
});
