import { isRecord, resolveJsonPointer } from '../../adapters/helpers.js';
import { collectComponentClosure, buildComponentsFromClosure } from './component-closure.js';
import { cloneStrip } from './clone-strip.js';
import { describeSubsetInInfo } from './subset-description.js';
import { parsePointerTokens } from './openapi-slice.js';

import type { SpecSliceScope } from './types.js';

function isAsyncApi3(document: Record<string, unknown>): boolean {
  return typeof document.asyncapi === 'string' && document.asyncapi.startsWith('3.');
}

const SLICE_ROOT_FIELDS = ['asyncapi', 'id', 'info', 'defaultContentType', 'servers'] as const;

export function scopeFromAsyncApiPointer(pointer: string): SpecSliceScope | undefined {
  const tokens = parsePointerTokens(pointer);

  if (tokens.length < 2) return undefined;
  if (tokens[0] === 'channels') return { kind: 'channel', channelId: tokens[1] };
  if (tokens[0] === 'operations') return { kind: 'async-operation', operationId: tokens[1] };

  return undefined;
}

export function extractAsyncApiSlice(
  document: Record<string, unknown>,
  scope: SpecSliceScope,
  maxRefDepth?: number,
): { document: Record<string, unknown> } | undefined {
  if (!isAsyncApi3(document)) return undefined;

  if (scope.kind === 'document') {
    return { document: cloneStrip(document, new Map()) };
  }

  if (scope.kind === 'async-operation') {
    document = withOperationMessagesOnly(document, scope.operationId);
  }

  const selection = selectChannelsAndOperations(document, scope);
  if (!selection) return undefined;
  const { keptChannels, keptOperations } = selection;

  const draft: Record<string, unknown> = {};
  for (const field of SLICE_ROOT_FIELDS) {
    if (document[field] !== undefined) draft[field] = document[field];
  }
  const channels = isRecord(document.channels) ? document.channels : {};
  const operations = isRecord(document.operations) ? document.operations : {};

  const draftChannels: Record<string, unknown> = {};
  for (const [channelId, channel] of Object.entries(channels)) {
    if (keptChannels.has(channelId)) draftChannels[channelId] = channel;
  }
  const draftOperations: Record<string, unknown> = {};
  for (const [operationId, operation] of Object.entries(operations)) {
    if (keptOperations.has(operationId)) draftOperations[operationId] = operation;
  }
  draft.channels = draftChannels;
  if (Object.keys(draftOperations).length) draft.operations = draftOperations;

  const retainRef = (ref: string): boolean => {
    if (ref.startsWith('#/servers/')) return document.servers !== undefined;
    const tokens = parsePointerTokens(ref);
    if (tokens[0] === 'channels') return keptChannels.has(tokens[1]);
    if (tokens[0] === 'operations') return keptOperations.has(tokens[1]);
    return false;
  };

  const closure = collectComponentClosure(document, [draft], retainRef, maxRefDepth);
  const components = buildComponentsFromClosure(document, closure.keep);
  if (components) draft.components = components;
  describeSubsetInInfo(draft, scope, closure.truncated ? maxRefDepth : undefined);

  return { document: cloneStrip(draft, closure.refTargets) };
}

export function asyncApiSliceTarget(
  document: unknown,
  scope: Extract<SpecSliceScope, { kind: 'channel' | 'async-operation' }>,
): string | undefined {
  if (!isRecord(document)) return undefined;
  const channels = isRecord(document.channels) ? document.channels : {};
  const addressOf = (channelId: string | undefined): string | undefined => {
    const channel = channelId === undefined ? undefined : channels[channelId];
    return isRecord(channel) && typeof channel.address === 'string' ? channel.address : undefined;
  };
  if (scope.kind === 'channel') return addressOf(scope.channelId);
  const operation = isRecord(document.operations)
    ? document.operations[scope.operationId]
    : undefined;
  if (!isRecord(operation) || typeof operation.action !== 'string') return undefined;
  const address = addressOf(channelRefTarget(operation));
  const action = operation.action.toUpperCase();
  return address === undefined ? action : `${action} ${address}`;
}

type Located = { value: unknown; path: string[] };
type ReadProperty = (owner: Record<string, unknown>, key: string) => void;

const MAX_REF_HOPS = 100;

/**
 * The value that `value` refers to through its chain of local `$ref`s, and where it is. A `$ref`
 * on the path of a pointer is followed too. `onRead` gets each property that a pointer reads.
 */
function followRefs(
  document: Record<string, unknown>,
  value: unknown,
  path: string[],
  onRead?: ReadProperty,
  hops = { left: MAX_REF_HOPS },
): Located {
  let located: Located = { value, path };
  while (isRecord(located.value) && typeof located.value.$ref === 'string') {
    const ref = located.value.$ref;
    if (!ref.startsWith('#/') || hops.left-- <= 0) break;
    let decoded = ref;
    try {
      decoded = decodeURIComponent(ref);
    } catch {
      // A ref that is not percent-encoded is read as it is.
    }
    let target: Located = { value: document, path: [] };
    for (const token of parsePointerTokens(decoded)) {
      const owner = followRefs(document, target.value, target.path, onRead, hops);
      if (!isRecord(owner.value)) {
        target = { value: undefined, path: [] };
        break;
      }
      onRead?.(owner.value, token);
      target = { value: owner.value[token], path: [...owner.path, token] };
    }
    if (target.value === undefined) break;
    located = target;
  }
  return located;
}

function replaceAt(
  node: Record<string, unknown>,
  path: string[],
  value: unknown,
): Record<string, unknown> {
  const [key, ...rest] = path;
  const child = node[key];
  return {
    ...node,
    [key]: rest.length && isRecord(child) ? replaceAt(child, rest, value) : value,
  };
}

type OperationChannel = {
  path: string[];
  channel: Record<string, unknown>;
  entries: Record<string, unknown>;
  listed: Set<unknown> | undefined;
};

/**
 * A copy of `document` in which the channel of the operation, and the channel of its reply, hold
 * only the messages that the operation and the reply list, and the messages that the rest of the
 * operation points into. A channel keeps all its messages when the operation or the reply that
 * uses it lists none.
 */
function withOperationMessagesOnly(
  document: Record<string, unknown>,
  operationId: string,
): Record<string, unknown> {
  const operations = isRecord(document.operations) ? document.operations : {};
  const operation = operations[operationId];
  if (!isRecord(operation)) return document;

  const channels = new Map<unknown, OperationChannel>();
  const addChannel = (channelOwner: Located, messages: unknown): void => {
    if (!isRecord(channelOwner.value)) return;
    const { value: channel, path } = followRefs(document, channelOwner.value.channel, [
      ...channelOwner.path,
      'channel',
    ]);
    if (!isRecord(channel) || !isRecord(channel.messages)) return;
    const listed = Array.isArray(messages)
      ? messages.map((message) => followRefs(document, message, []).value)
      : undefined;
    const known = channels.get(channel.messages);
    if (!known) {
      channels.set(channel.messages, {
        path,
        channel,
        entries: channel.messages,
        listed: listed && new Set(listed),
      });
    } else if (known.listed && listed) {
      for (const message of listed) known.listed.add(message);
    } else {
      known.listed = undefined;
    }
  };

  const operationAt: Located = { value: operation, path: ['operations', operationId] };
  addChannel(operationAt, operation.messages);
  const reply = followRefs(document, operation.reply, [...operationAt.path, 'reply']);
  addChannel(reply, isRecord(reply.value) ? reply.value.messages : undefined);

  const kept = new Map<unknown, Set<string>>();
  const reached: unknown[] = [operation];
  const keep: ReadProperty = (owner, key) => {
    const ids = kept.get(owner);
    if (!ids || ids.has(key)) return;
    ids.add(key);
    reached.push(owner[key]);
  };
  for (const { entries, listed } of channels.values()) {
    if (!listed) continue;
    kept.set(entries, new Set());
    for (const [id, message] of Object.entries(entries)) {
      if (listed.has(followRefs(document, message, []).value)) keep(entries, id);
    }
  }

  const seen = new Set<unknown>();
  while (reached.length) {
    const node = reached.pop();
    if (typeof node !== 'object' || node === null || seen.has(node) || kept.has(node)) continue;
    seen.add(node);
    if (isRecord(node) && typeof node.$ref === 'string') {
      reached.push(followRefs(document, node, [], keep).value);
    }
    for (const child of Object.values(node)) reached.push(child);
  }

  let result = document;
  for (const { path, channel, entries } of channels.values()) {
    const ids = kept.get(entries);
    if (!ids || ids.size === Object.keys(entries).length) continue;
    const { messages: _all, ...pruned } = channel;
    if (ids.size) {
      pruned.messages = Object.fromEntries(Object.entries(entries).filter(([id]) => ids.has(id)));
    }
    result = replaceAt(result, path, pruned);
  }
  return result;
}

type Selection = { keptChannels: Set<string>; keptOperations: Set<string> };

function channelRefTarget(operation: unknown): string | undefined {
  if (!isRecord(operation) || !isRecord(operation.channel)) return undefined;
  const ref = operation.channel.$ref;
  if (typeof ref !== 'string') return undefined;
  const tokens = parsePointerTokens(ref);
  return tokens[0] === 'channels' && tokens.length >= 2 ? tokens[1] : undefined;
}

function channelHasTag(channel: unknown, tagName: string): boolean {
  if (!isRecord(channel) || !Array.isArray(channel.tags)) return false;
  return channel.tags.some((tag) => isRecord(tag) && tag.name === tagName);
}

function selectChannelsAndOperations(
  document: Record<string, unknown>,
  scope: Exclude<SpecSliceScope, { kind: 'document' }>,
): Selection | undefined {
  const channels = isRecord(document.channels) ? document.channels : {};
  const operations = isRecord(document.operations) ? document.operations : {};

  const keptChannels = new Set<string>();
  const keptOperations = new Set<string>();

  const keepOperationsOfChannel = (channelId: string): void => {
    for (const [operationId, operation] of Object.entries(operations)) {
      if (channelRefTarget(operation) === channelId) keptOperations.add(operationId);
    }
  };

  switch (scope.kind) {
    case 'channel': {
      if (!(scope.channelId in channels)) return undefined;
      keptChannels.add(scope.channelId);
      keepOperationsOfChannel(scope.channelId);
      break;
    }
    case 'async-operation': {
      const operation = operations[scope.operationId];
      if (!isRecord(operation)) return undefined;
      keptOperations.add(scope.operationId);
      const channelId = channelRefTarget(operation);
      if (channelId && channelId in channels) keptChannels.add(channelId);
      break;
    }
    case 'tag': {
      for (const [channelId, channel] of Object.entries(channels)) {
        if (channelHasTag(channel, scope.tagName)) {
          keptChannels.add(channelId);
          keepOperationsOfChannel(channelId);
        }
      }
      if (keptChannels.size === 0) return undefined;
      break;
    }
    default:
      return undefined;
  }

  for (const operationId of keptOperations) {
    const operation = operations[operationId];
    if (!isRecord(operation)) continue;
    const reply = resolveReply(document, operation.reply);
    const replyChannel = isRecord(reply?.channel) ? reply.channel.$ref : undefined;
    if (typeof replyChannel !== 'string') continue;
    const tokens = parsePointerTokens(replyChannel);
    if (tokens[0] === 'channels' && tokens[1] && tokens[1] in channels) {
      keptChannels.add(tokens[1]);
    }
  }

  return { keptChannels, keptOperations };
}

function resolveReply(
  document: Record<string, unknown>,
  reply: unknown,
): Record<string, unknown> | undefined {
  if (!isRecord(reply)) return undefined;
  if (typeof reply.$ref === 'string' && reply.$ref.startsWith('#/')) {
    const resolved = resolveJsonPointer(document, reply.$ref);
    return isRecord(resolved) ? resolved : undefined;
  }
  return reply;
}
