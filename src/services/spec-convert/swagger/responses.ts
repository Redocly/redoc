import { mediaTypes, TYPE_PROPERTIES } from './parameters.js';
import type { Context, Obj } from './refs.js';
import { cloneJson, rec, safeDecode, sanitise } from './refs.js';
import { fixUpSchema } from './schema.js';

const ARRAY_PROPERTIES = ['items', 'minItems', 'maxItems', 'uniqueItems'] as const;

export function processResponse(ctx: Context, input: unknown, op?: Obj): void {
  const response = rec(input);
  if (!response) return;
  if (op && typeof op.produces === 'string') op.produces = [op.produces];
  if (typeof response.$ref === 'string') {
    if (response.$ref.startsWith('#/responses/')) {
      const name = safeDecode(response.$ref.slice('#/responses/'.length));
      response.$ref = `#/components/responses/${sanitise(name)}`;
    }
    const shared = op && sharedBodyWithOwnMediaTypes(ctx, String(response.$ref), op);
    if (!shared) return;
    delete response.$ref;
    Object.assign(response, { ...shared, ...response });
  }
  if (response.description === undefined || response.description === null)
    response.description = '';
  if (response.schema !== undefined) {
    fixUpSchema(response.schema);
    if (ctx.doc.produces && !Array.isArray(ctx.doc.produces)) delete ctx.doc.produces;
    const produces = responseTypes(op?.produces, ctx.doc.produces);
    const content: Obj = {};
    response.content = content;
    const examples = rec(response.examples);
    for (const type of produces) {
      const key = String(type);
      const media: Obj = { schema: cloneJson(response.schema) };
      content[key] = media;
      if (examples?.[key]) {
        media.examples = { response: { value: examples[key] } };
        delete examples[key];
      }
    }
    delete response.schema;
  }
  for (const [type, value] of Object.entries(rec(response.examples) ?? {})) {
    const content = rec(response.content) ?? {};
    response.content = content;
    const media = rec(content[type]) ?? {};
    content[type] = media;
    media.examples = { response: { value } };
  }
  delete response.examples;
  processHeaders(response);
}

/**
 * A copy of the shared response behind `ref`, when it has a body and the operation has other media types than the root.
 * The converted shared response lists the root media types, so such an operation can't refer to it.
 */
function sharedBodyWithOwnMediaTypes(ctx: Context, ref: string, op: Obj): Obj | undefined {
  const prefix = '#/components/responses/';
  if (!op.produces || !ref.startsWith(prefix)) return undefined;
  const name = ref.slice(prefix.length);
  // With a slash, the ref points into a response, not to one.
  const shared = name.includes('/') ? undefined : rec(ctx.sharedResponses.get(name));
  if (shared?.schema === undefined) return undefined;
  const own = responseTypes(op.produces, undefined);
  const root = responseTypes(undefined, ctx.doc.produces);
  return String(own) === String(root) ? undefined : cloneJson(shared);
}

function responseTypes(own: unknown, root: unknown): unknown[] {
  const types = mediaTypes(own, root);
  return types.length ? types : ['*/*'];
}

function processHeaders(response: Obj): void {
  const headers = rec(response.headers);
  if (!headers) return;
  for (const name of Object.keys(headers)) {
    if (name.toLowerCase() === 'status code') delete headers[name];
    else processHeader(headers[name]);
  }
}

function processHeader(input: unknown): void {
  const header = rec(input);
  if (!header) return;
  if (header.$ref) {
    if (typeof header.$ref === 'string' && header.$ref.startsWith('#/responses/')) {
      header.$ref = `#/components/responses/${header.$ref.slice('#/responses/'.length)}`;
    }
    return;
  }
  const schema = rec(header.schema) ?? {};
  header.schema = schema;
  if (header.type) schema.type = header.type;
  const items = rec(header.items);
  if (items && items.type !== 'array') delete items.collectionFormat;
  if (header.type === 'array') {
    const format = header.collectionFormat;
    if (format === 'multi') header.explode = true;
    else if (format === 'tsv') header['x-collectionFormat'] = 'tsv';
    else if (format !== 'ssv' && format !== 'pipes') header.style = 'simple';
    delete header.collectionFormat;
  } else if (header.collectionFormat) {
    delete header.collectionFormat;
  }
  delete header.type;
  for (const prop of [...TYPE_PROPERTIES, ...ARRAY_PROPERTIES]) {
    if (header[prop] === undefined) continue;
    schema[prop] = header[prop];
    delete header[prop];
  }
  fixUpSchema(schema);
}
