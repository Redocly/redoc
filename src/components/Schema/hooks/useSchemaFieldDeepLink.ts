import { useContext, useMemo } from 'react';

import type { DeepLinkSectionValue } from '../../../hooks/useDeepLinkSection.js';

import { buildAsyncApiSuffix, buildOpenApiFieldSuffix } from '../../../utils/deep-link.js';
import { DeepLinkSectionContext, useFieldDeepLinkUrl } from '../../../hooks/useDeepLinkSection.js';

export function buildSchemaFieldSuffix(
  sectionCtx: DeepLinkSectionValue | null,
  fieldPath: string,
): string {
  if (!sectionCtx) return '';

  if (sectionCtx.pathOnly) {
    return fieldPath ? buildOpenApiFieldSuffix({ path: fieldPath }) : '';
  }
  if (sectionCtx.asyncSection) {
    let suffix = buildAsyncApiSuffix({
      section: sectionCtx.asyncSection,
      messageKey: sectionCtx.messageKey,
      subsection: sectionCtx.t,
    });
    if (fieldPath) {
      suffix += `&path=${fieldPath}`;
    }
    return suffix;
  }
  return buildOpenApiFieldSuffix({
    t: sectionCtx.t,
    in: sectionCtx.in,
    c: sectionCtx.c,
    cb: sectionCtx.cb,
    ct: sectionCtx.ct,
    path: fieldPath,
  });
}

export function useSchemaFieldDeepLink(fieldPath: string): string {
  const sectionCtx = useContext(DeepLinkSectionContext);
  const fieldSuffix = useMemo(
    () => buildSchemaFieldSuffix(sectionCtx, fieldPath),
    [sectionCtx, fieldPath],
  );
  return useFieldDeepLinkUrl(fieldSuffix);
}

export function buildSchemaSectionKey(schemaId: string): string {
  return `schema=${schemaId}`;
}

/** The key that groups the collapsible fields of the enclosing section, or `''` outside a section. */
export function useSectionBaselineKey(): string {
  const sectionCtx = useContext(DeepLinkSectionContext);
  return useMemo(() => {
    if (sectionCtx?.collapsibleSection) return sectionCtx.collapsibleSection;
    if (sectionCtx?.pathOnly && sectionCtx.schemaId) {
      return buildSchemaSectionKey(sectionCtx.schemaId);
    }
    return buildSchemaFieldSuffix(sectionCtx, '');
  }, [sectionCtx]);
}
