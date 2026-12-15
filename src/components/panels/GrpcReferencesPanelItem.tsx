import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { styled } from 'styled-components';

import type { ReactElement, RefObject } from 'react';
import type { ReferencesNode } from '../../types/content.js';
import type { GrpcTypeReference } from '../../utils/grpc-reference-map.js';

import { GRPC_SCHEMA_ID_PREFIX } from '../../utils/grpc-reference-map.js';
import { grpcReferenceMapAtom } from '../../jotai/grpc.js';
import { schemaStoreAtom } from '../../jotai/schema.js';
import { markNavigationCauseAtom } from '../../jotai/telemetry.js';
import { RESOURCES, useTelemetry } from '../../telemetry/index.js';
import { useNavigationUrlNormalizer } from '../../hooks/useNormalizeUrl.js';
import {
  PanelWrapper,
  PanelHeading,
  PanelBody,
  PanelListItem,
  ListIcon,
  RefText,
  RefLink,
  RefFieldSpan,
} from './shared-panel-styles.js';

type ReferenceRow = {
  reference: GrpcTypeReference;
  typeTo: string;
  parts: { field: string; to: string }[];
};

type ReferenceGroupProps = {
  title?: string;
  rows: ReferenceRow[];
  onClick: (kind: GrpcTypeReference['kind']) => void;
};

export function GrpcReferencesPanelItem({ node }: { node: ReferencesNode }): ReactElement | null {
  const typeName = node.children[0]?.grpcTypeName;
  const referenceMap = useAtomValue(grpcReferenceMapAtom);
  const schemaStore = useAtomValue(schemaStoreAtom);
  const telemetry = useTelemetry();
  const normalizeUrl = useNavigationUrlNormalizer();
  const markNavigationCause = useSetAtom(markNavigationCauseAtom);
  const bodyRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => {
    const methods: ReferenceRow[] = [];
    const fields: ReferenceRow[] = [];
    for (const reference of (typeName && referenceMap[typeName]) || []) {
      const part = { field: reference.field, to: normalizeUrl(reference.fieldLink) };
      const previous = methods[methods.length - 1];
      if (reference.kind === 'method' && previous?.reference.name === reference.name) {
        previous.parts.push(part);
        continue;
      }
      const row = { reference, typeTo: normalizeUrl(reference.link), parts: [part] };
      (reference.kind === 'method' ? methods : fields).push(row);
    }
    return { methods, fields };
  }, [typeName, referenceMap, normalizeUrl]);
  const atEnd = useScrolledToEnd(bodyRef, groups);
  const fromKind = schemaStore[GRPC_SCHEMA_ID_PREFIX + typeName]?.data.enum ? 'enum' : 'message';
  const handleClick = useCallback(
    (kind: GrpcTypeReference['kind']) => {
      markNavigationCause('referencedIn');
      telemetry.sendReferencedInClickedMessage([
        {
          ...RESOURCES.grpcDocsReferencedInLink,
          fromKind,
          toKind: kind === 'method' ? 'operation' : 'message',
        },
      ]);
    },
    [markNavigationCause, telemetry, fromKind],
  );

  const { methods, fields } = groups;
  if (methods.length === 0 && fields.length === 0) return null;
  const titled = methods.length > 0 && fields.length > 0;

  return (
    <Wrapper className="panel-api-docs">
      <PanelHeading>{headerText(methods.length, fields.length)}</PanelHeading>
      <Body ref={bodyRef}>
        <ReferenceGroup
          title={titled ? 'Methods' : undefined}
          rows={methods}
          onClick={handleClick}
        />
        <ReferenceGroup title={titled ? 'Fields' : undefined} rows={fields} onClick={handleClick} />
      </Body>
      <Fade $visible={!atEnd} />
    </Wrapper>
  );
}

const ReferenceGroup = memo(function ReferenceGroup({
  title,
  rows,
  onClick,
}: ReferenceGroupProps): ReactElement | null {
  if (rows.length === 0) return null;

  return (
    <Group>
      {title && <GroupTitle>{title}</GroupTitle>}
      {rows.map(({ reference, typeTo, parts }) => (
        <Row key={reference.fieldLink}>
          <ListIcon />
          <RefText>
            <RefLink to={typeTo} onClick={() => onClick(reference.kind)}>
              {reference.name}
            </RefLink>
            <RefFieldSpan>
              {parts.map(({ field, to }, index) => (
                <Fragment key={field}>
                  {index > 0 && <Conjunction>{' and '}</Conjunction>}
                  <span>.</span>
                  <wbr />
                  <RefLink to={to} onClick={() => onClick(reference.kind)}>
                    {field}
                  </RefLink>
                </Fragment>
              ))}
            </RefFieldSpan>
          </RefText>
          {reference.package && <Package title={reference.package}>{reference.package}</Package>}
        </Row>
      ))}
    </Group>
  );
});

function headerText(methodCount: number, fieldCount: number): string {
  const parts = [countOf(methodCount, 'method'), countOf(fieldCount, 'field')].filter(Boolean);
  return `Referenced in ${parts.join(' and ')}`;
}

function countOf(count: number, noun: string): string {
  if (count === 0) return '';
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function useScrolledToEnd(ref: RefObject<HTMLElement | null>, content: unknown): boolean {
  const [atEnd, setAtEnd] = useState(true);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () =>
      setAtEnd(element.scrollTop + element.clientHeight >= element.scrollHeight - 1);
    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [ref, content]);

  return atEnd;
}

const Wrapper = styled(PanelWrapper)`
  position: relative;
`;

const Body = styled(PanelBody)`
  padding: 0 0 var(--spacing-xxs);
  gap: 0;
`;

const Group = styled.div`
  display: flex;
  flex-direction: column;
  padding: var(--spacing-xxs) 0;

  & + & {
    border-top: 1px solid var(--border-color-secondary, var(--border-color-primary));
  }
`;

const GroupTitle = styled.div`
  position: sticky;
  top: 0;
  z-index: 1;
  padding: var(--spacing-xs) var(--spacing-md) var(--spacing-xxs);
  font-family: var(--font-family-base);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--text-color-primary);
  background-color: var(--panel-bg-color, var(--bg-color));
`;

const Row = styled(PanelListItem)`
  align-items: flex-start;
  flex-wrap: wrap;
  padding: var(--spacing-xxs) var(--spacing-md);
  --link-decoration: none;
  --link-decoration-visited: none;
  --link-decoration-hover: underline;
  --link-color-visited: var(--link-color-primary);
  --link-color-primary-hover: var(--link-color-primary);
  --link-font-weight: var(--font-weight-semibold);

  > svg {
    margin-right: var(--spacing-xs);
  }

  > ${RefText} {
    flex: 1 1 0;
    min-width: 0;
  }

  ${RefFieldSpan} {
    --link-color-primary: var(--text-color-secondary);
    --link-color-visited: var(--text-color-secondary);
    --link-color-primary-hover: var(--text-color-secondary);
  }
`;

const Conjunction = styled.span`
  font-weight: var(--font-weight-regular);
  color: var(--text-color-description);
`;

const Package = styled.span`
  flex: 0 0 100%;
  min-width: 0;
  margin-top: -2px;
  padding-left: calc(22px + var(--spacing-xs));
  overflow: hidden;
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-regular);
  line-height: 18px;
  color: var(--text-color-description);
  white-space: nowrap;
  text-overflow: ellipsis;
`;

const Fade = styled.div<{ $visible: boolean }>`
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 48px;
  border-radius: 0 0 var(--panel-border-radius) var(--panel-border-radius);
  background: linear-gradient(to bottom, transparent, var(--panel-bg-color, var(--bg-color)));
  opacity: ${({ $visible }) => ($visible ? 1 : 0)};
  pointer-events: none;
  transition: opacity 0.15s;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;
