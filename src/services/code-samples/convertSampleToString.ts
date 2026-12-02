import type { MultipartSampleOptions } from './multipart-params.js';

import { MediaTypes } from '../../constants/openapi.js';
import { isPositionalMultipartMediaType, mediaTypeEssence } from '../../utils/media-type.js';
import { isStructured } from '../../utils/form-part-schema.js';
import { convertMultipartSample } from './multipart-params.js';

type RawSchema = Record<string, unknown> | undefined;

type ConverterConfig = {
  shouldConvert: (sample: unknown) => boolean;
  convert: (sample: unknown) => string;
  lineSeparator: string;
};

const sseTemplate = (fields: Record<string, unknown>): string => {
  const lines: string[] = [];
  if (fields.event !== undefined) lines.push(`event: ${fields.event}`);
  if (fields.data !== undefined) {
    const dataValue = fields.data;
    const dataStr = typeof dataValue === 'string' ? dataValue : JSON.stringify(dataValue);
    dataStr.split('\n').forEach((line) => {
      lines.push(`data: ${line}`);
    });
  }
  if (fields.id !== undefined) lines.push(`id: ${fields.id}`);
  if (fields.retry !== undefined) lines.push(`retry: ${fields.retry}`);
  return lines.join('\n');
};

const convertObjectToSSE = (obj: unknown): string => {
  if (Array.isArray(obj)) {
    return obj.map((item) => sseTemplate(item as Record<string, unknown>)).join('\n\n');
  }
  return sseTemplate(obj as Record<string, unknown>);
};

const convertObjectToJsonSeq = (obj: unknown): string => {
  const RECORD_SEPARATOR_DISPLAY = '0x1E';
  const LINE_FEED_DISPLAY = '0x0A';

  if (typeof obj === 'string') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj
      .map((item) => `${RECORD_SEPARATOR_DISPLAY}${JSON.stringify(item)}${LINE_FEED_DISPLAY}`)
      .join('\n');
  }

  return `${RECORD_SEPARATOR_DISPLAY}${JSON.stringify(obj)}${LINE_FEED_DISPLAY}`;
};

const convertObjectToJsonLines = (obj: unknown): string => {
  if (typeof obj === 'string') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => JSON.stringify(item)).join('\n');
  }

  return JSON.stringify(obj);
};

const MEDIA_TYPE_CONVERTERS: Record<string, ConverterConfig> = {
  [MediaTypes.EVENT_STREAM]: {
    shouldConvert: isStructured,
    convert: convertObjectToSSE,
    lineSeparator: '\n\n',
  },
  [MediaTypes.JSON_SEQ]: {
    shouldConvert: isStructured,
    convert: convertObjectToJsonSeq,
    lineSeparator: '\n',
  },
  [MediaTypes.JSONL]: {
    shouldConvert: isStructured,
    convert: convertObjectToJsonLines,
    lineSeparator: '\n',
  },
  [MediaTypes.NDJSON]: {
    shouldConvert: isStructured,
    convert: convertObjectToJsonLines,
    lineSeparator: '\n',
  },
};

export function convertSampleToString(
  sample: unknown,
  mime: string,
  schema?: RawSchema,
  repeat: boolean = false,
  options: MultipartSampleOptions = {},
): unknown {
  if (isPositionalMultipartMediaType(mime)) {
    return convertMultipartSample(sample, mime, schema, repeat, options);
  }
  const converter = MEDIA_TYPE_CONVERTERS[mediaTypeEssence(mime)];
  if (!converter?.shouldConvert(sample)) return sample;
  const converted = converter.convert(repeat && options.isItemSchema ? [sample] : sample);
  return repeat && converted !== ''
    ? Array.from({ length: 3 }, () => converted).join(converter.lineSeparator)
    : converted;
}

export function convertSequentialSample(
  sample: unknown,
  mime: string,
  schema: RawSchema,
  sampleVariant: ((variant: Record<string, unknown>) => unknown) | undefined,
  options?: MultipartSampleOptions,
): unknown {
  const items = sampleVariant
    ? oneOfVariants(schema)
        .map(sampleVariant)
        .filter((item) => item !== null && item !== undefined)
    : [];
  if (items.length > 0) return convertSampleToString(items, mime, schema, false, options);
  return convertSampleToString(sample, mime, schema, true, options);
}

function oneOfVariants(schema: RawSchema): Record<string, unknown>[] {
  const oneOf = schema?.oneOf;
  if (!Array.isArray(oneOf)) return [];
  return oneOf.filter(
    (variant): variant is Record<string, unknown> =>
      typeof variant === 'object' && variant !== null,
  );
}
