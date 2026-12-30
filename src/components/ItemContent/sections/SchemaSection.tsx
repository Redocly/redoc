import { memo, useMemo } from 'react';

import type { ReactElement } from 'react';
import type { ItemContentNode } from '../../../types/content.js';
import type { DeepLinkSectionValue } from '../../../hooks/useDeepLinkSection.js';

import { DeepLinkSectionContext } from '../../../hooks/useDeepLinkSection.js';
import { SchemaView } from '../../Schema/SchemaView.js';

const DEEP_LINK_SECTIONS: Partial<Record<ItemContentNode['variant'], string>> = {
  'grpc-request': 'request',
  'grpc-response': 'response',
};

/** The fields of one schema, such as the message that a gRPC method sends or returns. */
function SchemaSectionComponent({ node }: { node: ItemContentNode }): ReactElement | null {
  const { schemaId, variant } = node;
  const section = useMemo<DeepLinkSectionValue>(
    () => ({ t: DEEP_LINK_SECTIONS[variant] ?? variant, schemaId }),
    [variant, schemaId],
  );
  if (!schemaId) return null;

  return (
    <DeepLinkSectionContext.Provider value={section}>
      <SchemaView schemaId={schemaId} expandByDefault />
    </DeepLinkSectionContext.Provider>
  );
}

export const SchemaSection = memo(SchemaSectionComponent);
