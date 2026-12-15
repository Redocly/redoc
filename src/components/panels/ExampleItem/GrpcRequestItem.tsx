import { useMemo, type ReactElement } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { selectAtom } from 'jotai/utils';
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
import { appStore, languageAtom } from '../../../jotai/app.js';
import { schemaStoreAtom } from '../../../jotai/schema.js';
import { storeAtom } from '../../../jotai/store.js';
import { useDisplayedEnvironment } from '../../../hooks/useDisplayedEnvironment.js';
import { serverMatchesUrl } from '../../../services/code-samples/server-variables.js';
import { ServerDropdown } from './ServerDropdown.js';
import { useCopySampleTelemetry } from '../../../telemetry/index.js';
import { getGeneratorKey, getSyntaxHighlightLang } from '../../../utils/languages.js';
import { GRPC_CALL_KIND_LABELS } from '../../../utils/grpc-call-kind.js';
import {
  GRPC_SAMPLE_LANGUAGES,
  generateGrpcCodeSample,
  isGrpcSampleLanguage,
} from '../../../services/grpc-code-samples/index.js';

type LanguageTab = { key: string; lang: string; title: string };

const PAYLOAD_TAB: LanguageTab = { key: 'payload', lang: 'payload', title: 'Payload' };

/** The picked language as stored; `languageAtom` falls back to the first configured one instead. */
const storedLanguageAtom = selectAtom(appStore, (state) => state.language);

/** A gRPC method's request: the payload plus usage examples, following the oneof switcher. */
export function GrpcRequestItem({ node }: { node: GrpcRequestPanelItem }): ReactElement {
  const call = node.grpcCall;
  const path = `/${call.service}/${call.method}`;
  const schemaId = node.schemaId ?? '';
  const section = useMemo(() => ({ t: 'request', schemaId }), [schemaId]);
  const sampleSchemaId = useBodySamplingSchemaId(schemaId, undefined, section);
  const [sample] = useResolvedExamples(sampleSchemaId, undefined, undefined, undefined, section);
  const schemas = useAtomValue(schemaStoreAtom);
  const { grpcFiles, servers } = useAtomValue(storeAtom);
  const displayedServer = useDisplayedEnvironment()[0].server;
  const server = servers?.find((entry) => serverMatchesUrl(entry, displayedServer)) ?? servers?.[0];
  const { languages, activeTab, setLanguage } = useGrpcLanguages();
  const sendCopyTelemetry = useCopySampleTelemetry();
  const generator = getGeneratorKey(activeTab);

  const code = useMemo(
    () =>
      isGrpcSampleLanguage(generator)
        ? generateGrpcCodeSample(generator, {
            call,
            requestSchemaId: schemaId,
            sample,
            schemas,
            files: grpcFiles ?? {},
            server: server?.url,
          })
        : undefined,
    [generator, call, schemaId, sample, schemas, grpcFiles, server?.url],
  );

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
          {servers?.length ? (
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

/** The configured code-sample languages that have a gRPC generator, in configured order, plus Payload. */
function useGrpcLanguages(): {
  languages: LanguageTab[];
  activeTab: LanguageTab;
  setLanguage: (key: string) => void;
} {
  const [{ activeLanguage, languages: configured }, setLanguage] = useAtom(languageAtom);
  const storedLanguage = useAtomValue(storedLanguageAtom);
  const languages = useMemo(() => {
    const offered = (configured ?? [])
      .filter(({ lang }) => {
        const generator = getGeneratorKey({ lang });
        return generator === PAYLOAD_TAB.key || isGrpcSampleLanguage(generator);
      })
      .map(({ key, lang, title }) =>
        key === 'curl' ? { key, lang, title: 'grpcurl' } : { key, lang, title },
      );
    return offered.length > 0 ? offered : [...GRPC_SAMPLE_LANGUAGES, PAYLOAD_TAB];
  }, [configured]);
  const activeTab =
    languages.find(({ key }) => key === storedLanguage) ??
    languages.find(({ key }) => key === activeLanguage) ??
    languages[0];
  return { languages, activeTab, setLanguage };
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
