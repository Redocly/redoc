import type { Node } from '@redocly/markdoc';

export type AsyncMessageSubsection = 'payload' | 'headers' | 'bindings';

export type DescriptionFormatter = (desc: string | Node | Node[]) => string;

export type WalkScope = {
  callbackId?: string;
  messageKey?: string;
  pathOnly?: boolean;
};

/**
 * `format`, called once per distinct string for the lifetime of the returned function; a Markdoc
 * AST is formatted on every call. `format` must return the same text for the same string.
 */
export function formatEachStringOnce(format: DescriptionFormatter): DescriptionFormatter {
  const formatted = new Map<string, string>();
  return (desc) => {
    if (typeof desc !== 'string') return format(desc);
    let text = formatted.get(desc);
    if (text === undefined) {
      text = format(desc);
      formatted.set(desc, text);
    }
    return text;
  };
}
