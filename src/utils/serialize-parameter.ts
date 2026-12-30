import type { OpenAPIParameterLocation } from '../types/openapi.js';

import { parameterLocation } from '../types/openapi.js';
import { isRecord } from './is-record.js';
import { isFormUrlEncodedMediaType, isJsonLikeMediaType } from './media-type.js';
import { objectToHarParams, queryPairs } from './serialize-querystring.js';
import { tryDecodeURIComponent } from './string.js';

export type SerializableParameter = {
  name: string;
  in: OpenAPIParameterLocation;
  style?: string;
  explode?: boolean;
  /** Media type of a `content`-based parameter; when set, it decides the encoding and style is ignored. */
  serializationMime?: string;
};

export type ParameterPair = { name: string; value: string };

/** Name/value pairs for sending `value` as `param`, not percent-encoded (HAR convention). `null` and `undefined` give no pairs. A pair with an empty name is a whole query that has no name. */
export function serializeParameter(param: SerializableParameter, value: unknown): ParameterPair[] {
  if (value == null) return [];
  if (param.serializationMime) return serializeContent(param, value);

  const { name } = param;
  const style = param.style ?? defaultStyle(param.in);
  const explode = param.explode ?? style === 'form';

  if (Array.isArray(value)) {
    const items = value.map(stringifyItem);
    if (style === 'form' && explode) return items.map((item) => ({ name, value: item }));
    const named = items.map((item) => `${name}=${item}`);
    return [
      { name, value: joinStyled(name, style, explode, { list: items, named, isArray: true }) },
    ];
  }

  if (typeof value === 'object') {
    if (style === 'deepObject') {
      return deepObjectEntries(name, value).map(([key, item]) => ({
        name: key,
        value: stringifyItem(item),
      }));
    }
    const entries = Object.entries(value).map(([key, item]) => [key, stringifyItem(item)]);
    if (style === 'form' && explode)
      return entries.map(([key, item]) => ({ name: key, value: item }));
    const named = entries.map(([key, item]) => `${key}=${item}`);
    return [
      {
        name,
        value: joinStyled(name, style, explode, { list: entries.flat(), named, isArray: false }),
      },
    ];
  }

  const text = String(value);
  if (style === 'label') return [{ name, value: `.${text}` }];
  if (style === 'matrix') return [{ name, value: `;${name}=${text}` }];
  return [{ name, value: text }];
}

/** The plain value of a `serializedValue`: without the name, the style prefix and the percent-encoding that are added when it is sent. */
export function fromSerializedParameter(
  param: SerializableParameter,
  text: string,
  dataValue: unknown,
  schemaTypes: string | string[],
): unknown {
  const { name, in: location, style } = param;
  if (location === 'header') return text;
  if (location === 'path') {
    const prefix = style === 'matrix' ? `;${name}=` : style === 'label' ? '.' : '';
    if (text.startsWith(prefix)) return tryDecodeURIComponent(text.slice(prefix.length));
    return dataValue ?? tryDecodeURIComponent(text);
  }

  const isCookie = location === 'cookie';
  const plus = isCookie || keepsPlus(text, dataValue);
  const own = text.startsWith(`${name}=`) ? text.slice(name.length + 1) : text;
  const ownValue = tryDecodeURIComponent(plus ? own : own.replaceAll('+', ' '));
  if (param.serializationMime || !text.includes('=')) return ownValue;

  const query = isCookie ? text.replaceAll(/; ?/g, '&') : text;
  const pairs = new URLSearchParams(plus ? query.replaceAll('+', '%2B') : query);
  const keys = [...new Set(pairs.keys())];
  const valueOf = (key: string) => {
    const values = pairs.getAll(key);
    return values.length > 1 ? values : values[0];
  };
  if (keys.every((key) => key === name)) {
    const isArray = Array.isArray(dataValue) || schemaTypes.includes('array');
    return isArray && param.explode !== false ? pairs.getAll(name) : valueOf(name);
  }
  const isDeep = style === 'deepObject';
  const isObject = isDeep || isRecord(dataValue) || schemaTypes.includes('object');
  if (!isObject) return own === text ? tryDecodeURIComponent(text) : ownValue;
  const memberOf = (key: string) => (isDeep ? key.replace(`${name}[`, '').replace(/\]$/, '') : key);
  return Object.fromEntries(keys.map((key) => [memberOf(key), valueOf(key)]));
}

/** A plus stays a plus when it is one in `dataValue` or when the text is not encoded; otherwise it means a space. */
function keepsPlus(text: string, dataValue: unknown): boolean {
  const documented = JSON.stringify(dataValue) ?? '';
  if (documented.includes('+')) return !documented.includes(' ') || text.includes('%20');
  return !documented.includes(' ') && !text.includes('=') && !/%[0-9a-f]{2}/i.test(text);
}

export function deepObjectEntries(name: string, value: object): [string, unknown][] {
  return Object.entries(value).flatMap(([key, item]): [string, unknown][] => {
    const path = `${name}[${key}]`;
    const members = isRecord(item)
      ? Object.entries(item).filter(([, member]) => member !== null && member !== undefined)
      : [];
    return members.length > 0
      ? deepObjectEntries(path, Object.fromEntries(members))
      : [[path, item]];
  });
}

/**
 * The one text a single field holds (a path segment, a header, a form row): the pair values joined with commas,
 * or `name=value` pairs joined with `&` (`; ` for a cookie) when the pairs are named after object members.
 */
export function parameterValue(param: SerializableParameter, value: unknown): string {
  const pairs = serializeParameter(param, value);
  if (pairs.every((pair) => pair.name === param.name)) {
    return pairs.map((pair) => pair.value).join(',');
  }
  return joinPairs(pairs, param.in === 'cookie' ? '; ' : '&');
}

/** The example text the docs show for `param`: pairs joined as `name=value&…` for query, `name=value; …` for cookie, the text alone for a whole query without a name, the bare value for path and header. */
export function formatParameterExample(param: SerializableParameter, value: unknown): string {
  switch (param.in) {
    case 'query':
    case 'querystring':
      return joinPairs(serializeParameter(param, value), '&');
    case 'cookie':
      return joinPairs(serializeParameter(param, value), '; ');
    default:
      return parameterValue(param, value);
  }
}

export function isParameterLocation(value: unknown): value is OpenAPIParameterLocation {
  return Object.values<unknown>(parameterLocation).includes(value);
}

function serializeContent(param: SerializableParameter, value: unknown): ParameterPair[] {
  const mime = param.serializationMime;
  const isForm = isFormUrlEncodedMediaType(mime);
  const isQuerystring = param.in === 'querystring';
  if (isForm && typeof value === 'object' && value !== null) {
    const fields = objectToHarParams(value);
    if (isQuerystring) return fields;
    const text = collapseSameNamePairs(fields)
      .map((field) => `${encodeURIComponent(field.name)}=${encodeURIComponent(field.value)}`)
      .join('&');
    return [{ name: param.name, value: text }];
  }
  const text =
    typeof value === 'string'
      ? value
      : isJsonLikeMediaType(mime) || typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
  if (isQuerystring) {
    if (text === '') return [];
    if (!isForm) return [{ name: '', value: text }];
    if (text.includes('=')) return queryPairs(text);
  }
  return [{ name: param.name, value: text }];
}

type StyledItems = {
  /** Array items, or an object's keys and values in order */
  list: string[];
  /** `name=item` per array item, or `key=value` per object member */
  named: string[];
  isArray: boolean;
};

function joinStyled(name: string, style: string, explode: boolean, items: StyledItems): string {
  const { list, named, isArray } = items;
  const exploded = isArray ? list : named;
  switch (style) {
    case 'spaceDelimited':
      return list.join(' ');
    case 'pipeDelimited':
      return list.join('|');
    case 'label':
      return explode ? `.${exploded.join('.')}` : `.${list.join(',')}`;
    case 'matrix':
      return explode ? named.map((part) => `;${part}`).join('') : `;${name}=${list.join(',')}`;
    case 'simple':
      return explode ? exploded.join(',') : list.join(',');
    default:
      return list.join(',');
  }
}

function collapseSameNamePairs(pairs: ParameterPair[]): ParameterPair[] {
  const grouped = new Map<string, string[]>();
  for (const pair of pairs) {
    const values = grouped.get(pair.name);
    if (values) {
      values.push(pair.value);
    } else {
      grouped.set(pair.name, [pair.value]);
    }
  }
  return [...grouped].map(([name, values]) => ({ name, value: values.join(',') }));
}

function joinPairs(pairs: ParameterPair[], separator: string): string {
  return pairs
    .map((pair) => (pair.name === '' ? pair.value : `${pair.name}=${pair.value}`))
    .join(separator);
}

function stringifyItem(value: unknown): string {
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
}

function defaultStyle(location: OpenAPIParameterLocation): string {
  return location === 'path' || location === 'header' ? 'simple' : 'form';
}
