import { useContext, useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { styled } from 'styled-components';

import type { ReactElement } from 'react';
import type { MediaTypeContent } from '../../../types/content.js';
import type { FormFieldEncoding } from '../../../utils/form-urlencoded.js';

import { hasSerializationStyle } from '../../../utils/form-urlencoded.js';

import { DeepLinkSectionContext, useCallbackScope } from '../../../hooks/useDeepLinkSection.js';
import { useCollapsibleState } from '../../../hooks/useExpandableSection.js';
import { useHeadingTag } from '../../../hooks/useHeadingTag.js';
import { usePartContentType } from '../../../hooks/usePartContentTypes.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { useUrlHash } from '../../../hooks/useUrlHash.js';
import { schemaEntryAtom } from '../../../jotai/schema.js';
import { globalOptionsAtom } from '../../../jotai/store.js';
import {
  contentTypeRanges,
  ITEM_PART_KEY,
  partKeyOfRow,
  prefixIndexOfPartKey,
} from '../../../utils/form-part-schema.js';
import { isRecord } from '../../../utils/is-record.js';
import { tryDecodeURIComponent } from '../../../utils/string.js';
import { SrOnly } from '../../common/SrOnly.js';
import { buildSchemaFieldSuffix, useSectionBaselineKey } from '../hooks/useSchemaFieldDeepLink.js';
import { CircleIconSpan, FieldDetailLabel, ShowProperty, StyledNested } from '../styled.js';
import { cycleColorsByLevel } from '../utils.js';
import { SchemaView } from '../SchemaView.js';
import { VariantDropdown } from './VariantDropdown.js';

/**
 * The part encodings of a body, or of a multipart part nested in it, or the media types of the
 * parameters and headers that declare `content`, as `encoding`. `partPath` prefixes the
 * keys of its parts in `encodingHeaders` and in the content type picks: `''` for the body,
 * `file/` for the parts nested in the part `file`.
 */
export type BodyEncoding = Pick<
  MediaTypeContent,
  'encoding' | 'encodingHeaders' | 'prefixEncoding' | 'itemEncoding'
> & { partPath?: string };

type FieldEncodingProps = {
  name: string;
  level: number;
  bodyEncoding: BodyEncoding;
};

export function FieldContentTypes({
  name,
  bodyEncoding,
}: Omit<FieldEncodingProps, 'level'>): ReactElement | null {
  const translate = useSpecTranslate();
  const key = partKeyOfRow(name);
  const part = partEncoding(bodyEncoding, key);
  // OpenAPI ignores `contentType` once `style`, `explode` or `allowReserved` is set.
  const { ranges, concrete } = contentTypeRanges(
    part && !hasSerializationStyle(part) ? part.contentType : undefined,
  );
  const section = useContext(DeepLinkSectionContext);
  // The samples end after the prefix items, so a choice on the `[n...]` row would change nothing,
  // and no sample shows a callback response.
  const hasChoice =
    concrete.length > 1 && key === name && !(section?.t === 'response' && section.cb);
  const fixed = hasChoice ? ranges.filter((range) => !concrete.includes(range)) : ranges;

  if (ranges.length === 0) {
    return null;
  }

  return (
    <ContentTypes>
      <SrOnly>{translate('contentType', 'Content type')}:</SrOnly>
      {hasChoice && (
        <ContentTypeDropdown
          partPath={(bodyEncoding.partPath ?? '') + key}
          contentTypes={concrete}
        />
      )}
      {fixed.length > 0 && <FieldDetailLabel>{fixed.join(', ')}</FieldDetailLabel>}
    </ContentTypes>
  );
}

export function FieldHeaders({
  name,
  level,
  bodyEncoding,
}: FieldEncodingProps): ReactElement | null {
  const partPath = (bodyEncoding.partPath ?? '') + partKeyOfRow(name);
  const headers = bodyEncoding.encodingHeaders?.[partPath];

  return headers ? (
    <PartHeaders
      name={partPath}
      level={level}
      headerSchemaId={headers.headerSchemaId}
      headerEncoding={headers.headerEncoding}
    />
  ) : null;
}

/** The part encodings nested in the multipart part of the row `name`, for its child rows, as deep as the samples keep them. */
export function nestedBodyEncoding(
  bodyEncoding: BodyEncoding,
  name: string,
): BodyEncoding | undefined {
  const key = partKeyOfRow(name);
  const part = partEncoding(bodyEncoding, key);
  if (!part?.encoding && !part?.prefixEncoding && !part?.itemEncoding) return undefined;
  return {
    encoding: part.encoding,
    prefixEncoding: part.prefixEncoding,
    itemEncoding: part.itemEncoding,
    encodingHeaders: bodyEncoding.encodingHeaders,
    partPath: `${bodyEncoding.partPath ?? ''}${key}/`,
  };
}

/** `body` when it has part encodings to show in its schema rows. */
export function bodyEncodingOf(body: MediaTypeContent | undefined): BodyEncoding | undefined {
  return body?.encoding || body?.prefixEncoding || body?.itemEncoding ? body : undefined;
}

/**
 * The content types and headers of the parts that `itemEncoding` describes, for a body schema
 * that has no `[n...]` row for them; nothing when there is nothing to show.
 */
export function ItemPartEncoding({
  bodyEncoding,
}: {
  bodyEncoding: BodyEncoding;
}): ReactElement | null {
  const translate = useSpecTranslate();
  const contentType = bodyEncoding.itemEncoding?.contentType;

  if (
    !contentType &&
    !bodyEncoding.encodingHeaders?.[(bodyEncoding.partPath ?? '') + ITEM_PART_KEY]
  ) {
    return null;
  }

  return (
    <ItemPart>
      {contentType ? (
        <ItemPartLine>
          <FieldDetailLabel aria-hidden="true">
            {translate('contentType', 'Content type')}:
          </FieldDetailLabel>
          <FieldContentTypes name={ITEM_PART_KEY} bodyEncoding={bodyEncoding} />
        </ItemPartLine>
      ) : null}
      <FieldHeaders name={ITEM_PART_KEY} level={1} bodyEncoding={bodyEncoding} />
    </ItemPart>
  );
}

function partEncoding(body: BodyEncoding, key: string): FormFieldEncoding | undefined {
  if (key === ITEM_PART_KEY) return body.itemEncoding;
  const index = prefixIndexOfPartKey(key);
  return index === undefined ? body.encoding?.[key] : body.prefixEncoding?.[index];
}

/** Whether the URL links to a header of one of the parts at `partPaths` in the surrounding section. */
export function useLinksToPartHeaders(partPaths: readonly string[]): boolean {
  const section = useContext(DeepLinkSectionContext);
  const hash = useUrlHash({ enabled: partPaths.length > 0 });
  return useMemo(() => {
    if (!section || !hash) return false;
    const decoded = tryDecodeURIComponent(hash.slice(1)).toLowerCase();
    return partPaths.some((partPath) =>
      decoded.includes(
        buildSchemaFieldSuffix({ ...section, in: `encoding/${partPath}` }, '').toLowerCase(),
      ),
    );
  }, [section, hash, partPaths]);
}

/** The part paths with headers among the parts nested in `bodyEncoding`. */
export function nestedPartsWithHeaders(bodyEncoding: BodyEncoding | undefined): string[] {
  const { partPath, encodingHeaders } = bodyEncoding ?? {};
  return partPath && encodingHeaders
    ? Object.keys(encodingHeaders).filter((key) => key.startsWith(partPath))
    : [];
}

function ContentTypeDropdown({
  partPath,
  contentTypes,
}: {
  partPath: string;
  contentTypes: string[];
}): ReactElement {
  const [value, select] = usePartContentType(partPath, contentTypes);

  return (
    <VariantDropdown
      className="part-content-type"
      options={contentTypes.map((contentType) => ({
        label: contentType,
        value: contentType,
      }))}
      value={value}
      onChange={(option) => select(option.value ?? value)}
    />
  );
}

function PartHeaders({
  name,
  level,
  headerSchemaId,
  headerEncoding,
}: {
  name: string;
  level: number;
  headerSchemaId: string;
  headerEncoding?: Record<string, FormFieldEncoding>;
}): ReactElement {
  const translate = useSpecTranslate();
  const headingTag = useHeadingTag(useCallbackScope() ? 6 : 5);
  const section = useContext(DeepLinkSectionContext);
  const collapsibleSection = useSectionBaselineKey();
  const headersSection = useMemo(
    () =>
      section && {
        ...section,
        in: `encoding/${name}`,
        schemaId: headerSchemaId,
        collapsibleSection,
      },
    [section, name, headerSchemaId, collapsibleSection],
  );
  const isDeepLinkTarget = useLinksToPartHeaders(useMemo(() => [name], [name]));
  const { schemasExpansionLevel } = useAtomValue(globalOptionsAtom);
  const [isExpanded, setExpanded] = useCollapsibleState(
    collapsibleSection,
    schemasExpansionLevel === Infinity,
    isDeepLinkTarget,
  );
  const headers = useAtomValue(schemaEntryAtom(headerSchemaId))?.data.properties;
  const count = isRecord(headers) ? Object.keys(headers).length : 0;
  const bodyEncoding = useMemo(
    () => headerEncoding && { encoding: headerEncoding },
    [headerEncoding],
  );
  const show = translate('actions.show', 'Show');
  const label =
    count === 1
      ? `${show} ${translate('partHeader', 'header')}`
      : `${show} ${count} ${translate('partHeaders', 'headers')}`;

  return (
    <>
      <HeadersTitle as={headingTag}>
        <ShowProperty
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setExpanded(!isExpanded)}
        >
          <CircleIconSpan
            aria-hidden="true"
            $color={isExpanded ? cycleColorsByLevel(level) : undefined}
          >
            {isExpanded ? '−' : '+'}
          </CircleIconSpan>
          {isExpanded ? (
            <span key="expanded">{translate('header', 'Headers')}</span>
          ) : (
            <span key="collapsed">{label}</span>
          )}
        </ShowProperty>
      </HeadersTitle>
      {isExpanded && (
        <HeaderRows $level={level}>
          <DeepLinkSectionContext.Provider value={headersSection}>
            <SchemaView schemaId={headerSchemaId} expandByDefault bodyEncoding={bodyEncoding} />
          </DeepLinkSectionContext.Provider>
        </HeaderRows>
      )}
    </>
  );
}

const HeadersTitle = styled.h5`
  margin: 0;
  padding: 0;
  font-size: inherit;
  font-weight: inherit;
`;

const HeaderRows = styled(StyledNested)`
  margin-bottom: var(--spacing-xs);

  .schema-property-item:last-child {
    padding-bottom: 0;
    border-bottom: none;
  }
`;

const ItemPart = styled.div`
  display: flex;
  flex-direction: column;
  gap: var(--spacing-xxs);
  padding-bottom: var(--spacing-sm);
  border-bottom: 1px solid var(--border-color-primary);
`;

const ItemPartLine = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--spacing-xxs);
`;

const ContentTypes = styled.span`
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--spacing-xxs);
  min-width: 0;
  max-width: 100%;

  .part-content-type {
    min-width: 0;
    max-width: 100%;
  }

  .button {
    min-width: 0;
    max-width: 100%;
    padding: 0 var(--spacing-xs);
    line-height: var(--line-height-sm);
  }

  && svg {
    position: relative;
    top: 1px;
    flex-shrink: 0;
    visibility: visible;
  }
`;
