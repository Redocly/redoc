import { useMemo, type ReactElement } from 'react';
import { useAtomValue } from 'jotai';
import { styled } from 'styled-components';

import type { GrpcRequestPanelItem } from '../../../types/content.js';

import { CallKindIcon } from '@redocly/theme/components/Tags/CallKindIcon';
import { CopyButton } from '@redocly/theme/components/Buttons/CopyButton';

import { CodeBlockPanel, StyledCodeBlock } from '../styled.js';
import { HttpVerb, PathLabel, StaticPathWrapper, StyledPanelHeader } from './styled.js';
import { PayloadDisplay } from './selectors.js';
import { useBodySamplingSchemaId } from './hooks.js';
import { useResolvedExamples } from '../../ItemContent/hooks.js';
import { LanguageDropdown } from '../LanguageItem/LanguageDropdown.js';
import { storeAtom } from '../../../jotai/store.js';
import { ServerDropdown } from './ServerDropdown.js';
import { useCopySampleTelemetry } from '../../../telemetry/index.js';
import { getSyntaxHighlightLang } from '../../../utils/languages.js';
import { GRPC_CALL_KIND_LABELS } from '../../../utils/grpc-call-kind.js';
import { grpcServers } from '../../../utils/grpc-servers.js';
import { PAYLOAD_LANGUAGE_TAB, type LanguageTab } from './useCodeSampleLanguages.js';

type GrpcCodeSamples = {
  languages: LanguageTab[];
  activeTab: LanguageTab;
  setLanguage: (key: string) => void;
  code?: string;
};

const PAYLOAD_ONLY: GrpcCodeSamples = {
  languages: [PAYLOAD_LANGUAGE_TAB],
  activeTab: PAYLOAD_LANGUAGE_TAB,
  setLanguage: () => undefined,
};

/** A gRPC method's request sample, following the oneof switcher. */
export function GrpcRequestItem({ node }: { node: GrpcRequestPanelItem }): ReactElement {
  const call = node.grpcCall;
  const path = `/${call.service}/${call.method}`;
  const schemaId = node.schemaId ?? '';
  const section = useMemo(() => ({ t: 'request', schemaId }), [schemaId]);
  const sampleSchemaId = useBodySamplingSchemaId(schemaId, undefined, section);
  const [sample] = useResolvedExamples(sampleSchemaId, undefined, undefined, undefined, section);
  const documentServers = useAtomValue(storeAtom).servers;
  const servers = useMemo(() => grpcServers(documentServers), [documentServers]);
  // oxlint-disable-next-line prefer-const -- CE strips the reassignment below.
  let codeSamples = PAYLOAD_ONLY;
  const { languages, activeTab, setLanguage, code } = codeSamples;
  const sendCopyTelemetry = useCopySampleTelemetry();

  const methodPath = (
    <>
      <CallKindLabel color={call.kind}>
        {GRPC_CALL_KIND_LABELS[call.kind]}
        <CallKindIcon callKind={call.kind} />
      </CallKindLabel>
      <PathLabel title={path}>{path}</PathLabel>
    </>
  );

  return (
    <CodeBlockPanel
      className="panel-request-samples"
      header={() => (
        <StyledPanelHeader isExpandable={false}>
          {servers.length ? (
            <ServerDropdown
              servers={servers}
              method={call.kind}
              path={path}
              label={<MethodPath>{methodPath}</MethodPath>}
            />
          ) : (
            <MethodPathWrapper>
              {methodPath}
              <PathCopyButton data={path} />
            </MethodPathWrapper>
          )}
          <LanguageDropdown activeTab={activeTab.key} samples={languages} onChange={setLanguage} />
        </StyledPanelHeader>
      )}
      isExpandable={false}
    >
      {code === undefined ? (
        <PayloadDisplay
          payload={sample}
          emptyMessage="// No payload sample"
          snippetType="request"
        />
      ) : (
        <StyledCodeBlock
          lang={getSyntaxHighlightLang(activeTab.lang)}
          source={code}
          header={{
            className: 'code-block-header',
            controls: {
              copy: {
                onClick: () => sendCopyTelemetry({ type: 'request', lang: activeTab.lang }),
              },
            },
          }}
        />
      )}
    </CodeBlockPanel>
  );
}

const MethodPath = styled.span`
  display: inline-flex;
  align-items: baseline;
  gap: var(--spacing-xxs);
  min-width: 0;
`;

const MethodPathWrapper = styled(StaticPathWrapper)`
  /* Beats the StaticPathWrapper rules, which the page can load after these. */
  && {
    align-items: baseline;
    gap: var(--spacing-xxs);
    overflow: visible;
  }
`;

const CallKindLabel = styled(HttpVerb)`
  --tag-content-padding: 0;

  /* Beats the HttpVerb rules, which the page can load after these. */
  && {
    align-self: auto;
  }
`;

const PathCopyButton = styled(CopyButton)`
  align-self: center;
  margin-block: -1px;
`;
