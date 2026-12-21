import markdoc from '@redocly/markdoc';
import { getJsxConvertedAttributes } from '@redocly/markdoc/html';

import type { Schema } from '@redocly/markdoc';

import {
  ALLOWED_ATTRIBUTES,
  ALLOWED_TAGS,
  ALLOWED_URI,
  ARIA_ATTRIBUTE,
  ATTRIBUTE_WHITESPACE,
  DATA_ATTRIBUTE,
  DATA_URI_TAGS,
  DOCUMENT_NAMED_TAGS,
  FORBID_CONTENTS,
  URI_SAFE_ATTRIBUTES,
} from './sanitizeAllowlists.js';

// Raw HTML is parsed into `html` tag nodes whose `attrs` are React props: map each prop the parser
// makes from an allowed attribute back to that attribute (`input` adds its `defaultValue` and
// `defaultChecked` props). Any other prop is not an attribute and is dropped.
let attributeByProp: Map<string, string> | undefined;

function attributeOfProp(prop: string): string | undefined {
  if (!attributeByProp) {
    attributeByProp = new Map();
    for (const attribute of ALLOWED_ATTRIBUTES) {
      for (const tagName of ['input', undefined]) {
        for (const key of Object.keys(getJsxConvertedAttributes({ [attribute]: '' }, tagName))) {
          attributeByProp.set(key, attribute);
        }
      }
    }
  }
  return attributeByProp.get(prop);
}

function isAllowedUrl(tagName: string, attribute: string, value: string): boolean {
  if (URI_SAFE_ATTRIBUTES.has(attribute)) return true;
  if (ALLOWED_URI.test(value.replace(ATTRIBUTE_WHITESPACE, ''))) return true;
  if (
    (attribute === 'src' || attribute === 'xlink:href' || attribute === 'href') &&
    value.startsWith('data:') &&
    DATA_URI_TAGS.has(tagName)
  ) {
    return true;
  }
  return value === '';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

function isStyleObject(value: unknown): boolean {
  return (
    isPlainObject(value) &&
    Object.values(value).every((entry) => typeof entry === 'string' || typeof entry === 'number')
  );
}

function isAllowedProp(tagName: string, prop: string, value: unknown): boolean {
  if (DATA_ATTRIBUTE.test(prop) || ARIA_ATTRIBUTE.test(prop)) {
    return ['string', 'number', 'boolean'].includes(typeof value);
  }
  const attribute = attributeOfProp(prop);
  if (attribute === undefined) return false;
  if (attribute === 'name' && DOCUMENT_NAMED_TAGS.has(tagName)) return false;
  if (attribute === 'style') return isStyleObject(value);
  if (typeof value === 'boolean') return true;
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  return isAllowedUrl(tagName, attribute, String(value));
}

function sanitizeAttrs(tagName: string, attrs: unknown): Record<string, unknown> {
  if (!isPlainObject(attrs)) return {};
  const entries = Object.entries(attrs);
  const safeEntries = entries.filter(([prop, value]) => isAllowedProp(tagName, prop, value));
  return safeEntries.length === entries.length ? attrs : Object.fromEntries(safeEntries);
}

function withSanitizedHtml(schema: Schema): Schema {
  const innerTransform = schema.transform;
  return {
    ...schema,
    transform(node, config) {
      const { name, attrs } = node.transformAttributes(config);
      const tagName = typeof name === 'string' ? name.toLowerCase() : '';
      if (!ALLOWED_TAGS.has(tagName)) {
        return FORBID_CONTENTS.has(tagName) || tagName === '' ? [] : node.transformChildren(config);
      }
      const safeAttrs = sanitizeAttrs(tagName, attrs);
      const result = innerTransform
        ? innerTransform.call(this, node, config)
        : new markdoc.Tag(schema.render ?? tagName, safeAttrs, node.transformChildren(config));
      if (!markdoc.Tag.isTag(result)) return result;
      return new markdoc.Tag(result.name, safeAttrs, result.children);
    },
  };
}

function withSanitizedJsonSchema(schema: Schema): Schema {
  const innerTransform = schema.transform;
  return {
    ...schema,
    transform(node, config) {
      let result;
      if (innerTransform) {
        result = innerTransform.call(this, node, config);
      } else if (schema.render) {
        result = new markdoc.Tag(
          schema.render,
          node.transformAttributes(config),
          node.transformChildren(config),
        );
      } else {
        return node.transformChildren(config);
      }
      if (!markdoc.Tag.isTag(result)) return result;
      const options = isPlainObject(result.attributes.options) ? result.attributes.options : {};
      return new markdoc.Tag(
        result.name,
        { ...result.attributes, options: { ...options, sanitize: true } },
        result.children,
      );
    },
  };
}

/**
 * Returns `tags` with its `html` tag wrapped to drop elements, attributes and unsafe URLs outside
 * the allowlists at transform time (elements in `FORBID_CONTENTS` drop their content too; others
 * leave their content in place). It also drops the `name` of `DOCUMENT_NAMED_TAGS` elements, so a
 * description cannot replace a `document` property. When a `json-schema` tag is present, also
 * sets `options.sanitize` to `true` on its output so nested schemas inherit sanitization in their
 * own renderer. Returns `tags` unchanged when neither tag is present.
 */
export function withSanitizedHtmlTags<T extends Record<string, Schema>>(tags: T): T {
  if (!tags.html && !tags['json-schema']) return tags;
  return {
    ...tags,
    ...(tags.html && { html: withSanitizedHtml(tags.html) }),
    ...(tags['json-schema'] && { 'json-schema': withSanitizedJsonSchema(tags['json-schema']) }),
  };
}
