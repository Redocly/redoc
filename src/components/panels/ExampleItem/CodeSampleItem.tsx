import { useMemo, useCallback, type ReactElement } from 'react';

import type { CodeSamplePanelItem } from '../../../types/content.js';

import { exampleName } from '../../../services/code-samples/example-key.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { CodeBlockPanel, StyledCodeBlock } from '../styled.js';
import { getLangKey, getSyntaxHighlightLang } from '../../../utils/languages.js';

import { useExamplePanel } from './hooks.js';
import {
  VariantPicker,
  ExampleDescription,
  ExampleSelector,
  MediaTypeSelector,
  PayloadDisplay,
} from './selectors.js';
import { LanguageDropdown } from '../LanguageItem/LanguageDropdown.js';
import { StyledPanelHeader } from './styled.js';
import { ServerDropdown } from './ServerDropdown.js';
import { useOperationEvents } from '../../../events/useOperationEvents.js';
import { useCodeSampleLanguages, WEBHOOK_LANGUAGE_SAMPLES } from './useCodeSampleLanguages.js';
import { usePanelWithDocumentServers } from './usePanelWithDocumentServers.js';

export function CodeSampleItem({ node: specNode }: { node: CodeSamplePanelItem }): ReactElement {
  // oxlint-disable-next-line prefer-const -- CE strips the reassignment below.
  let node = usePanelWithDocumentServers(specNode);
  const translate = useSpecTranslate();
  const source = node.source;
  const panel = useExamplePanel(node);
  const {
    mediaTypes,
    activeMediaType,
    schemaId: effectiveSchemaId,
    exampleIds: effectiveExampleIds,
    selectedExample,
    payload,
    variantSelection: discriminatorSelection,
  } = panel;
  const encoding = panel.content?.encoding;
  const prefixEncoding = panel.content?.prefixEncoding;
  const itemEncoding = panel.content?.itemEncoding;

  const hasPayloadData = (effectiveExampleIds?.length ?? 0) > 0 || !!effectiveSchemaId;

  const { languages, filteredDefinitionSamples, activeLanguage, setLanguage } =
    useCodeSampleLanguages(node, hasPayloadData);

  const activeExampleName = selectedExample && exampleName(selectedExample);

  const payloadForDisplay = useMemo(() => {
    return payload;
  }, [payload]);

  const code = useMemo(() => {
    if (activeLanguage === 'payload') return '';

    const defSample = filteredDefinitionSamples?.find((ds) => getLangKey(ds) === activeLanguage);
    if (defSample) {
      let sample = defSample.source;
      return sample;
    }

    // oxlint-disable-next-line prefer-const -- CE strips the assignment below, leaving this undefined.
    let generated: string | undefined;
    return generated ?? `// ${translate('unsupportedLanguage', 'Language is not supported.')}`;
  }, [activeLanguage, filteredDefinitionSamples, translate]);

  const activeLang = languages.find((l) => l.key === activeLanguage) ?? languages[0];
  const defSampleForLang = node.definitionSamples?.find((ds) => getLangKey(ds) === activeLanguage);
  const activeSampleLang = defSampleForLang?.lang ?? activeLang?.lang;
  const highlightLang = activeSampleLang && getSyntaxHighlightLang(activeSampleLang);
  const events = useOperationEvents(source);
  const onCopy = () =>
    events.sampleCopied({
      type: 'request',
      lang: activeSampleLang,
      label: activeLang?.title,
      mediaType: activeMediaType,
      exampleId: activeExampleName,
    });

  const onLanguageSelect = useCallback(
    (key: string) => {
      setLanguage(key);
      const selected = (node.isWebhook ? WEBHOOK_LANGUAGE_SAMPLES : languages).find(
        (l) => l.key === key,
      );
      if (selected) events.languageSwitched({ lang: selected.lang, label: selected.title });
    },
    [setLanguage, languages, node.isWebhook, events],
  );

  const method = source.method;
  const path = source.path;
  const isPayloadView = activeLanguage === 'payload';
  // Custom `x-codeSamples` are static strings — the discriminator dropdown
  // can't influence them, so hide it to avoid misleading users into thinking
  // their selection is being applied.
  const hasCustomCodeSample = !isPayloadView && Boolean(defSampleForLang);
  const hasSpecExamples = (effectiveExampleIds?.length ?? 0) > 0;

  return (
    <>
      <CodeBlockPanel
        className="panel-request-samples"
        header={() => (
          <StyledPanelHeader isExpandable={false}>
            <ServerDropdown
              servers={node.servers ?? []}
              method={method}
              path={path}
              operation={source}
            />
            <LanguageDropdown
              activeTab={activeLanguage}
              samples={node.isWebhook ? WEBHOOK_LANGUAGE_SAMPLES : languages}
              onChange={onLanguageSelect}
            />
          </StyledPanelHeader>
        )}
        isExpandable={false}
      >
        {mediaTypes.length > 1 && (
          <MediaTypeSelector
            mediaTypes={mediaTypes}
            value={activeMediaType}
            onChange={panel.selectMediaType}
            label={
              isPayloadView
                ? translate('contentType', 'Payload media type')
                : translate('contentType', 'Request media type')
            }
          />
        )}
        {!hasCustomCodeSample && !hasSpecExamples && (
          <VariantPicker selection={discriminatorSelection} />
        )}
        <ExampleSelector
          exampleIds={effectiveExampleIds}
          selectedIdx={panel.selectedIdx}
          onSelect={panel.selectExample}
        />
        <ExampleDescription key={selectedExample?.id} description={selectedExample?.description} />
        {isPayloadView ? (
          <PayloadDisplay
            payload={payloadForDisplay}
            emptyMessage={`// ${translate('noRequestPayload', 'No request payload')}`}
            mediaType={activeMediaType}
            encoding={encoding}
            prefixEncoding={prefixEncoding}
            itemEncoding={itemEncoding}
            schemaId={effectiveSchemaId}
            snippetType="request"
            operation={source}
            exampleId={activeExampleName}
          />
        ) : (
          <StyledCodeBlock
            lang={highlightLang}
            source={code}
            header={{
              className: 'code-block-header',
              controls: { copy: { onClick: onCopy } },
            }}
          />
        )}
      </CodeBlockPanel>
    </>
  );
}
