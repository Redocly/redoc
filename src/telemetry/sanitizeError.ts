import type { EventPayload } from '@redocly/redoc-opentelemetry';

import { isRecord } from '../utils/is-record.js';

type ErrorDetails = NonNullable<EventPayload<'com.redocly.error.occurred'>[0]['details']>;
type ErrorName = NonNullable<ErrorDetails['name']>;

const KNOWN_NAME_FLAGS: Record<Exclude<ErrorName, 'other'>, true> = {
  TypeError: true,
  RangeError: true,
  ReferenceError: true,
  SyntaxError: true,
  URIError: true,
  Error: true,
};

/** URLs and absolute file paths. */
const LOCATION_PATTERN = /[a-z][a-z0-9+.-]{0,63}:\/\/\S+|(?:[A-Za-z]:)?(?:[\\/][\w.@%-]+){2,}/g;

/** `.proto` file names, also relative: the gRPC parser names the file in its messages. */
const PROTO_FILE_PATTERN = /(?<![\w.@%\\/-])[\w.@%-]+(?:[\\/][\w.@%-]+)*\.proto\b/g;

/** Single-quoted parser tokens such as `'x'` or `':'`. */
const SINGLE_QUOTED_PATTERN = /'[^']*'/g;

const MESSAGE_MAX = 200;
const STACK_MAX = 2000;
const LOAD_FAILURE_MESSAGE_MAX = 120;

function strip(text: string): string {
  return text.replace(PROTO_FILE_PATTERN, '<path>').replace(LOCATION_PATTERN, '<path>');
}

export function sanitizeErrorDetails(error: Error, componentStack?: string | null): ErrorDetails {
  const stack = componentStack ?? error.stack ?? '';
  const name = (Object.hasOwn(KNOWN_NAME_FLAGS, error.name) ? error.name : 'other') as ErrorName;
  const [cause]: unknown[] = error instanceof AggregateError ? error.errors : [];
  const { name: causeName, message: causeMessage } = isRecord(cause) ? cause : {};
  const message =
    error.message ||
    [name === 'other' && error.name, causeName, causeMessage]
      .filter((part) => typeof part === 'string' && part !== '')
      .join(': ');
  return {
    name,
    stackFrames: stack.split('\n').filter((line) => /^\s*(at |in )/.test(line)).length,
    message: strip(message).slice(0, MESSAGE_MAX),
    ...(stack ? { stack: strip(stack).slice(0, STACK_MAX) } : {}),
  };
}

/**
 * The first line of `message` up to its first double quote, with `specUrl` (relative too),
 * single-quoted tokens, URLs, paths and `.proto` file names replaced, at most 120 characters.
 */
export function sanitizeLoadFailureMessage(message: string, specUrl?: string): string {
  const withoutSpecUrl = specUrl ? message.split(specUrl).join('<path>') : message;
  const firstLine = withoutSpecUrl.split('\n', 1)[0];
  // Double quotes wrap API description snippets, which can contain quotes of their own.
  const quote = firstLine.indexOf('"');
  const kept = quote === -1 ? firstLine : `${firstLine.slice(0, quote)}<text>`;
  return strip(kept.replace(SINGLE_QUOTED_PATTERN, '<text>')).slice(0, LOAD_FAILURE_MESSAGE_MAX);
}
