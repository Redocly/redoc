import { useState, useContext, useMemo, useCallback } from 'react';
import { styled } from 'styled-components';
import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { CallbackPayloadPanelItem } from '../../../types/content.js';

import { CodeBlockPanel, StyledCodeBlock } from '../styled.js';
import { useExamplePanel } from './hooks.js';
import {
  ExampleDescription,
  ExampleSelector,
  MediaTypeSelector,
  PayloadDisplay,
} from './selectors.js';
import { StyledPanelHeader } from './styled.js';
import { ServerDropdown } from './ServerDropdown.js';
import { LanguageDropdown } from '../LanguageItem/LanguageDropdown.js';
import { itemStoreFieldAtom } from '../../../jotai/itemStore.js';
import { ItemIdContext } from '../../../hooks/useDeepLinkSection.js';
import { getSyntaxHighlightLang } from '../../../utils/languages.js';
import { usePanelWithPartContentTypes } from '../../../hooks/usePartContentTypes.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { useOperationEvents } from '../../../events/useOperationEvents.js';
import { exampleName } from '../../../services/code-samples/example-key.js';

const PAYLOAD_KEY = 'payload';

const ServerDropdownWrap = styled.div`
  min-width: 0;
  overflow: hidden;
  flex: 1 1 auto;
`;

export function CallbackPayloadItem({
  node: specNode,
}: {
  node: CallbackPayloadPanelItem;
}): ReactElement | null {
  const translate = useSpecTranslate();
  const node = usePanelWithPartContentTypes(specNode);
  const itemId = useContext(ItemIdContext) ?? '';
  const selectedCallback = useAtomValue(itemStoreFieldAtom({ itemId, key: 'selectedCallback' }));
  const callbackName = node.callbackName;
  const definitionSamples = node.definitionSamples;

  const isVisible = callbackName != null && selectedCallback === callbackName;
  const panel = useExamplePanel(node);
  const { content, selectedExample } = panel;
  const [activeKey, setActiveKey] = useState(PAYLOAD_KEY);

  const languages = useMemo(() => {
    const items: { key: string; lang: string; title: string }[] = [
      { key: PAYLOAD_KEY, lang: 'json', title: 'Payload' },
    ];
    if (definitionSamples) {
      for (const ds of definitionSamples) {
        const key = `x-${ds.lang}`;
        items.push({ key, lang: ds.lang, title: ds.label || ds.lang });
      }
    }
    return items;
  }, [definitionSamples]);

  const activeDefSample = useMemo(() => {
    if (activeKey === PAYLOAD_KEY || !definitionSamples) return undefined;
    return definitionSamples.find((ds) => `x-${ds.lang}` === activeKey);
  }, [activeKey, definitionSamples]);

  const operation = {
    method: (node.httpVerb ?? 'post').toUpperCase(),
    path: node.path ?? 'Callback',
  };
  const events = useOperationEvents(operation);

  const onLanguageSelect = useCallback((key: string) => setActiveKey(key), []);

  if (!isVisible) {
    return null;
  }

  return (
    <CodeBlockPanel
      className="panel-callback-samples"
      header={() => (
        <StyledPanelHeader isExpandable={false}>
          <ServerDropdownWrap>
            <ServerDropdown
              servers={node.servers ?? []}
              method={operation.method}
              path={operation.path}
              operation={operation}
            />
          </ServerDropdownWrap>
          <LanguageDropdown activeTab={activeKey} samples={languages} onChange={onLanguageSelect} />
        </StyledPanelHeader>
      )}
      isExpandable={false}
    >
      {activeDefSample ? (
        <StyledCodeBlock
          lang={getSyntaxHighlightLang(activeDefSample.lang)}
          source={activeDefSample.source}
          header={{
            className: 'code-block-header',
            controls: {
              copy: {
                onClick: () =>
                  events.sampleCopied({
                    type: 'callback',
                    lang: activeDefSample.lang,
                    label: activeDefSample.label,
                  }),
              },
            },
          }}
        />
      ) : (
        <>
          <MediaTypeSelector
            mediaTypes={panel.mediaTypes}
            value={panel.activeMediaType}
            onChange={panel.selectMediaType}
            label={translate('contentType', 'Payload media type')}
          />
          <ExampleSelector
            exampleIds={panel.exampleIds}
            selectedIdx={panel.selectedIdx}
            onSelect={panel.selectExample}
          />
          <ExampleDescription
            key={selectedExample?.id}
            description={selectedExample?.description}
          />
          <PayloadDisplay
            payload={panel.payload}
            emptyMessage="// No callback payload"
            mediaType={panel.activeMediaType}
            encoding={content?.encoding}
            prefixEncoding={content?.prefixEncoding}
            itemEncoding={content?.itemEncoding}
            schemaId={panel.schemaId}
            snippetType="callback"
            operation={operation}
            exampleId={selectedExample && exampleName(selectedExample)}
          />
        </>
      )}
    </CodeBlockPanel>
  );
}
