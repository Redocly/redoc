import type { OpenAPIParameterLocation } from '../types/openapi.js';

import { parameterLocation } from '../types/openapi.js';
import { isFormUrlEncodedMediaType, isJsonLikeMediaType } from './media-type.js';
import { objectToHarParams } from './serialize-querystring.js';

export type SerializableParameter = {
  name: string;
  in: OpenAPIParameterLocation;
  style?: string;
  explode?: boolean;
  /** Media type of a `content`-based parameter; when set, it decides the encoding and style is ignored. */
  serializationMime?: string;
};

export type ParameterPair = { name: string; value: string };

/** Name/value pairs for sending `value` as `param`, not percent-encoded (HAR convention). `null` and `undefined` give no pairs. */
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
    const entries = Object.entries(value).map(([key, item]) => [key, stringifyItem(item)]);
    if (style === 'deepObject') {
      return entries.map(([key, item]) => ({ name: `${name}[${key}]`, value: item }));
    }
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

/** The example text the docs show for `param`: pairs joined as `name=value&…` for query, `name=value; …` for cookie, the bare value for path and header. */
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
  if (isFormUrlEncodedMediaType(mime) && typeof value === 'object' && value !== null) {
    const fields = collapseSameNamePairs(objectToHarParams(value));
    if (param.in === 'querystring') return fields;
    const text = fields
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
  return pairs.map((pair) => `${pair.name}=${pair.value}`).join(separator);
}

function stringifyItem(value: unknown): string {
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
}

function defaultStyle(location: OpenAPIParameterLocation): string {
  return location === 'path' || location === 'header' ? 'simple' : 'form';
}
