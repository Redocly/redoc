import { memo } from 'react';
import { styled } from 'styled-components';

import type { ReactElement } from 'react';

import { Markdown as MarkdownWrapper } from '@redocly/theme/components/Markdown/Markdown';

import { isMarkdocAst, isRenderableTree } from '../../adapters/utils/markdoc.js';
import { stringifyValue } from '../../services/schema/propertyBuilder.js';
import { isRecord } from '../../utils/is-record.js';
import { Markdown } from './Markdown.js';

export type VendorExtensionsProps = {
  extensions: Record<string, unknown>;
};

function VendorExtensionsComponent({ extensions }: VendorExtensionsProps): ReactElement | null {
  if (Object.keys(extensions).length === 0) {
    return null;
  }

  return (
    <>
      {Object.entries(extensions).map(([key, value]) => (
        <Extension forwardedAs="div" key={key}>
          {isRecord(value) && 'description' in value ? (
            <>
              <ExtensionName>{key.substring(2)}</ExtensionName>
              <ExtensionFields>
                {Object.entries(value).map(([field, fieldValue]) => {
                  const markdown = field === 'description' ? toMarkdownSources(fieldValue) : null;
                  return (
                    <Field key={field}>
                      <FieldName>{field}</FieldName>
                      <FieldValue>
                        {markdown
                          ? markdown.map((source, index) => (
                              <Markdown key={index} source={source} />
                            ))
                          : stringifyValue(fieldValue)}
                      </FieldValue>
                    </Field>
                  );
                })}
              </ExtensionFields>
            </>
          ) : (
            <Field>
              <ExtensionName>{key.substring(2)}</ExtensionName>
              <FieldValue>{stringifyValue(value)}</FieldValue>
            </Field>
          )}
        </Extension>
      ))}
    </>
  );
}

function toMarkdownSources(value: unknown): unknown[] | null {
  if (isMarkdown(value)) return [value];
  if (Array.isArray(value) && value.every(isMarkdown)) return value;
  return null;
}

function isMarkdown(value: unknown): boolean {
  return typeof value === 'string' || isMarkdocAst(value) || isRenderableTree(value);
}

export const VendorExtensions = memo(VendorExtensionsComponent);

const Extension = styled(MarkdownWrapper)`
  & + & {
    margin-top: var(--spacing-xs);
  }
`;

const ExtensionName = styled.span`
  font-family: var(--font-family-monospaced);
  font-size: var(--font-size-base);
  line-height: var(--line-height-base);
  font-weight: var(--font-weight-semibold);
`;

const ExtensionFields = styled.div`
  padding-left: var(--spacing-sm);
`;

const Field = styled.div`
  display: flex;
  gap: var(--spacing-xs);
  font-size: var(--font-size-base);
  line-height: var(--line-height-base);
`;

const FieldName = styled.span`
  flex-shrink: 0;
  min-width: 88px;
  font-weight: var(--font-weight-regular, 400);
  color: var(--text-color-description);
`;

const FieldValue = styled.div`
  min-width: 0;
  font-family: var(--font-family-base);
  font-weight: var(--font-weight-regular, 400);
  color: var(--text-color-secondary);

  p {
    margin: 0;
  }
`;
