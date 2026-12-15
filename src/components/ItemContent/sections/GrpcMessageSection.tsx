import { memo, useMemo } from 'react';

import type { ReactElement } from 'react';
import type { ItemContentNode } from '../../../types/content.js';
import type { DeepLinkSectionValue } from '../../../hooks/useDeepLinkSection.js';

import { DeepLinkSectionContext } from '../../../hooks/useDeepLinkSection.js';
import { SchemaView } from '../../Schema/SchemaView.js';

/** The fields of the message a gRPC method sends or returns. */
function GrpcMessageSectionComponent({ node }: { node: ItemContentNode }): ReactElement | null {
  const { schemaId, variant } = node;
  const section = useMemo<DeepLinkSectionValue>(
    () => ({ t: variant === 'grpc-request' ? 'request' : 'response', schemaId }),
    [variant, schemaId],
  );
  if (!schemaId) return null;

  return (
    <DeepLinkSectionContext.Provider value={section}>
      <SchemaView schemaId={schemaId} expandByDefault />
    </DeepLinkSectionContext.Provider>
  );
}

export const GrpcMessageSection = memo(GrpcMessageSectionComponent);
