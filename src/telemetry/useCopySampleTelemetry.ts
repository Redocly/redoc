import { useCallback } from 'react';

import { useTelemetry } from '../hooks/useTelemetry.js';
import { RESOURCES } from './events.js';
import { languageOf } from './fields.js';

export type SampleCopy = { type: 'request' | 'response'; lang?: string };

export function useCopySampleTelemetry(): (copy: SampleCopy) => void {
  const telemetry = useTelemetry();
  return useCallback(
    ({ type, lang }: SampleCopy) =>
      telemetry.sendCopyCodeSnippetClickedMessage([
        {
          ...RESOURCES.copyCodeSnippetButton,
          snippetType: type,
          ...(lang ? { language: languageOf(lang) } : {}),
        },
      ]),
    [telemetry],
  );
}
