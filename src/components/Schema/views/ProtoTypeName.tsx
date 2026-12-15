import { useAtomValue } from 'jotai';
import { Link } from 'react-router';
import { styled } from 'styled-components';

import type { ReactElement } from 'react';
import type { ProtoTypeLabel } from '../../../types/schema.js';

import { schemaDefinitionSlugMapAtom } from '../../../jotai/store.js';
import { useNavigationUrlNormalizer } from '../../../hooks/useNormalizeUrl.js';
import { SchemaTypeLabel } from '../styled.js';

/** The link sits inside the label: as a sibling, `SchemaTypeLabel` would add a comma before it. */
export function ProtoTypeName({ label }: { label: ProtoTypeLabel }): ReactElement {
  return (
    <SchemaTypeLabel>
      {label.prefix ? <span>{label.prefix}</span> : null}
      <ProtoTypeLink name={label.name} schemaName={label.schemaName} />
    </SchemaTypeLabel>
  );
}

export function ProtoTypeLink({
  name,
  schemaName,
}: {
  name: string;
  schemaName?: string;
}): ReactElement {
  const slugMap = useAtomValue(schemaDefinitionSlugMapAtom);
  const normalizeUrl = useNavigationUrlNormalizer();
  const slug = schemaName ? slugMap[schemaName] : undefined;

  return slug ? <TypeLink to={normalizeUrl(slug)}>{name}</TypeLink> : <span>{name}</span>;
}

/** `&&&` outranks the Markdown link styles of the schema definition tag on message pages. */
const TypeLink = styled(Link)`
  overflow-wrap: anywhere;

  &&& {
    color: var(--link-color-primary);
    text-decoration: none;
  }

  &&&:hover {
    text-decoration: underline;
  }
`;
