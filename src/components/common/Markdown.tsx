import { memo, useMemo } from 'react';
import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';

import { isMarkdocAst, isRenderableTree } from '../../adapters/utils/markdoc.js';
import { useMarkdownAdapter } from '../../contexts/markdownAdapter.js';
import { globalOptionsAtom } from '../../jotai/store.js';

export type MarkdownProps = {
  // A raw markdown string (lazily-rendered schema/parameter descriptions or plain strings the
  // build kept unparsed) or an already-parsed AST (item descriptions parsed at build). The host
  // adapter's `parse` normalizes both before `render` turns the result into React.
  source: unknown;
};

const UNRENDERABLE = Symbol('unrenderable');

function MarkdownComponent({ source }: MarkdownProps): ReactElement {
  const adapter = useMarkdownAdapter();
  const options = useAtomValue(globalOptionsAtom);
  const parsed = useMemo(() => {
    const markdown = toMarkdownSource(source);
    return markdown === UNRENDERABLE ? UNRENDERABLE : adapter.parse(markdown);
  }, [adapter, source]);
  const rendered = useMemo(
    () => (parsed === UNRENDERABLE ? null : adapter.render(parsed, options)),
    [adapter, parsed, options],
  );
  return <>{rendered}</>;
}

function toMarkdownSource(source: unknown): unknown {
  if (typeof source === 'number' || typeof source === 'boolean') return String(source);
  if (typeof source !== 'object' || source === null) return source;
  return isMarkdocAst(source) || isRenderableTree(source) ? source : UNRENDERABLE;
}

export const Markdown = memo(MarkdownComponent);
