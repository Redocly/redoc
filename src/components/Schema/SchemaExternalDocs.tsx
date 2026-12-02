import type { ReactElement } from 'react';
import type { ExternalDocsType } from '../../types/schema.js';

import { ExternalDocsLink } from './styled.js';

export function SchemaExternalDocs({
  externalDocs,
}: {
  externalDocs?: ExternalDocsType;
}): ReactElement | null {
  if (!externalDocs?.url) return null;
  return (
    <ExternalDocsLink href={externalDocs.url} target="_blank" rel="noopener noreferrer">
      {renderExternalDocsLabel(externalDocs.description)}
    </ExternalDocsLink>
  );
}

function renderExternalDocsLabel(value: unknown): string {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return 'Find more info here';
}
