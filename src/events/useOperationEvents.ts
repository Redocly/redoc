import { useMemo } from 'react';
import { useAtomValue } from 'jotai';

import type {
  AnalyticsEvent as OperationEventFields,
  CodeSamplesCopiedEvent,
} from '../types/events.js';

import { globalOptionsAtom } from '../jotai/store.js';
import {
  normalizeProtocol,
  RESOURCES,
  useCopySampleTelemetry,
  useTelemetry,
} from '../telemetry/index.js';
import { operationName } from '../services/code-samples/operation-name.js';
import { AnalyticsEvent } from './types.js';

export type EventOperation = { method: string; path: string; summary?: string };

export type OperationEvents = {
  sampleCopied(copy: {
    type: CodeSamplesCopiedEvent['type'];
    lang?: string;
    label?: string;
    mediaType?: string;
    exampleId?: string;
  }): void;
  languageSwitched(sample: { lang: string; label: string }): void;
  serverSwitched(server: { url: string; index: number; total: number }): void;
};

type OperationFields = Pick<
  OperationEventFields,
  'operationId' | 'operationPath' | 'operationHttpVerb' | 'operationSummary'
>;

function toEventOperation(operation: EventOperation): OperationFields {
  return {
    operationId: `${operation.method}:${operation.path}`,
    operationPath: operation.path,
    operationHttpVerb: operation.method,
    operationSummary: operationName(operation),
  };
}

/** The operation of a panel item that stores `httpVerb` and `path`; `undefined` when either is missing. */
export function panelOperation(item: {
  httpVerb?: string;
  path?: string;
  summary?: string;
}): EventOperation | undefined {
  return item.httpVerb && item.path
    ? { method: item.httpVerb.toUpperCase(), path: item.path, summary: item.summary }
    : undefined;
}

/**
 * Host callbacks (`options.events`) fire only when `operation` is given; OTel messages always fire.
 * `languageSwitched` sends no OTel message: `LanguageDropdown` sends it for every language picker.
 */
export function useOperationEvents(operation?: EventOperation): OperationEvents {
  const { events } = useAtomValue(globalOptionsAtom);
  const telemetry = useTelemetry();
  const sendCopyTelemetry = useCopySampleTelemetry();
  const method = operation?.method;
  const path = operation?.path;
  const summary = operation?.summary;

  return useMemo(() => {
    const fields =
      method !== undefined && path !== undefined
        ? toEventOperation({ method, path, summary })
        : undefined;

    return {
      sampleCopied({ type, lang, label, mediaType, exampleId }) {
        sendCopyTelemetry({ type: type === 'request' ? 'request' : 'response', lang });
        if (fields)
          events?.codeSamplesCopy?.({
            eventType: AnalyticsEvent.CodeSampleCopied,
            resource: 'Redocly_CodeSample',
            action: 'CodeSampleCopied',
            ...fields,
            exampleId,
            exampleMimeType: mediaType ?? '',
            label: label ?? '',
            lang: lang ?? '',
            type,
          });
      },
      languageSwitched({ lang, label }) {
        if (fields)
          events?.codeSamplesLanguageSwitch?.({
            eventType: AnalyticsEvent.CodeSampleLanguageSwitched,
            resource: 'Redocly_CodeSample',
            action: 'LanguageSwitched',
            ...fields,
            label: label || lang,
            lang,
          });
      },
      serverSwitched({ url, index, total }) {
        telemetry.sendSwitchServersClickedMessage([
          { ...RESOURCES.switchServersButton, index, total, protocol: normalizeProtocol(url) },
        ]);
        if (fields)
          events?.targetServerSwitch?.({
            eventType: AnalyticsEvent.TargetServerSwitched,
            resource: 'Redocly_CodeSample',
            action: 'TargetServerSwitched',
            ...fields,
            serverUrl: url,
          });
      },
    };
  }, [method, path, summary, events, telemetry, sendCopyTelemetry]);
}
