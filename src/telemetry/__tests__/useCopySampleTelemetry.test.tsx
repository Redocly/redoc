import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

import type { ReactNode } from 'react';

import { TelemetryContext } from '../../contexts/telemetry.js';
import { useCopySampleTelemetry } from '../useCopySampleTelemetry.js';

function renderCopyTelemetry() {
  const telemetry = { sendCopyCodeSnippetClickedMessage: vi.fn() };
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <TelemetryContext.Provider value={telemetry as never}>{children}</TelemetryContext.Provider>
    );
  }
  const { result } = renderHook(() => useCopySampleTelemetry(), { wrapper: Wrapper });
  return { send: result.current, telemetry };
}

describe('useCopySampleTelemetry', () => {
  it('sends the snippet type and the language of the copied sample', () => {
    const { send, telemetry } = renderCopyTelemetry();

    send({ type: 'request', lang: 'graphql' });

    expect(telemetry.sendCopyCodeSnippetClickedMessage).toHaveBeenCalledExactlyOnceWith([
      {
        id: 'copyCodeSnippetButton',
        object: 'button',
        uri: 'urn:redocly:redoc:ui:button:copyCodeSnippetButton',
        snippetType: 'request',
        language: 'graphql',
      },
    ]);
  });

  it('reports a language outside the known list as other', () => {
    const { send, telemetry } = renderCopyTelemetry();

    send({ type: 'request', lang: 'Acme Payments SDK' });

    expect(telemetry.sendCopyCodeSnippetClickedMessage.mock.calls[0][0][0]).toMatchObject({
      language: 'other',
    });
  });

  it('omits the language when the sample has none', () => {
    const { send, telemetry } = renderCopyTelemetry();

    send({ type: 'response' });

    expect(telemetry.sendCopyCodeSnippetClickedMessage.mock.calls[0][0][0]).not.toHaveProperty(
      'language',
    );
  });
});
