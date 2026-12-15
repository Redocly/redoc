import { useAtomValue } from 'jotai';
import { styled } from 'styled-components';

import type { ReactElement } from 'react';
import type { GrpcSignature } from '../../types/proto.js';

import { schemaEntryAtom } from '../../jotai/schema.js';
import { requestStreams, responseStreams } from '../../utils/grpc-call-kind.js';
import { ProtoTypeLink } from '../Schema/views/ProtoTypeName.js';

export function GrpcMethodSignature({
  name,
  signature,
}: {
  name: string;
  signature: GrpcSignature;
}): ReactElement {
  const { kind, request, response } = signature;
  return (
    <Signature data-testid="grpc-method-signature">
      <CallPart
        keyword="rpc"
        opening={` ${name}(`}
        streams={requestStreams(kind)}
        message={request}
      />
      <span> </span>
      <CallPart keyword="returns" opening=" (" streams={responseStreams(kind)} message={response} />
    </Signature>
  );
}

function CallPart({
  keyword,
  opening,
  streams,
  message,
}: {
  keyword: string;
  opening: string;
  streams: boolean;
  message: string;
}): ReactElement {
  return (
    <Part>
      <Keyword>{keyword}</Keyword>
      <span>{opening}</span>
      <wbr />
      {streams ? <Keyword>stream </Keyword> : null}
      <MessageName fullName={message} />
      <span>)</span>
    </Part>
  );
}

function MessageName({ fullName }: { fullName: string }): ReactElement {
  const entry = useAtomValue(schemaEntryAtom(`components/schemas/${fullName}`));
  const title = typeof entry?.data.title === 'string' ? entry.data.title : fullName;
  return <ProtoTypeLink name={title} schemaName={fullName} />;
}

const Signature = styled.div`
  margin-bottom: var(--spacing-base);
  color: var(--text-color-primary);
  font-family: var(--font-family-monospaced);
  font-size: var(--font-size-base);
  line-height: var(--line-height-base);
  overflow-wrap: anywhere;
`;

const Part = styled.span`
  display: inline-block;
  max-width: 100%;
`;

const Keyword = styled.span`
  color: var(--text-color-description);
`;
