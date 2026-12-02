import { createContext, useContext } from 'react';

import { RedocTelemetry } from '../telemetry/RedocTelemetry.js';

export const noopTelemetry = new RedocTelemetry({ disabled: true });

export const TelemetryContext = createContext<RedocTelemetry>(noopTelemetry);

export function useRedocTelemetry(): RedocTelemetry {
  return useContext(TelemetryContext);
}

/** `false` for a component rendered outside an api-docs root, which provides no telemetry. */
export function useHasRedocTelemetry(): boolean {
  return useContext(TelemetryContext) !== noopTelemetry;
}
