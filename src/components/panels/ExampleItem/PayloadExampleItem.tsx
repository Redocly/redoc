import { styled } from 'styled-components';

import type { ReactElement } from 'react';
import type { PayloadExamplesPanelItem } from '../../../types/content.js';

import { PanelHeader } from '@redocly/theme/components/Panel/PanelHeader';

import { CodeBlockPanel } from '../styled.js';
import { useResolvedExamples } from '../../ItemContent/hooks.js';
import { useExamplePanel } from './hooks.js';
import {
  VariantPicker,
  ExampleDescription,
  ExampleSelector,
  MediaTypeSelector,
  PayloadDisplay,
} from './selectors.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';

export function PayloadExampleItem({ node }: { node: PayloadExamplesPanelItem }): ReactElement {
  const panel = useExamplePanel(node);
  const { activeMediaType, content, exampleIds, selectedExample } = panel;
  const translate = useSpecTranslate();

  const generated = useResolvedExamples(
    panel.samplingSchemaId,
    undefined,
    undefined,
    activeMediaType,
    undefined,
    content?.prefixEncoding,
    content?.itemEncoding,
    content?.isItemSchema,
  );
  // A headers-only example has no payload of its own: show the schema sample.
  const payload = panel.samples[panel.selectedIdx] ?? generated[0];
  const activeExampleHeaders = selectedExample?.headers;

  if (panel.samples.length === 0 && !panel.isMessageWithoutPayload) {
    return <></>;
  }

  return (
    <CodeBlockPanel
      className="panel-response-samples"
      header={() => (
        <SamplesPanelHeader isExpandable={false}>
          {node.panelLabel ?? translate('payload', 'Payload')}
        </SamplesPanelHeader>
      )}
      isExpandable={false}
    >
      <MediaTypeSelector
        mediaTypes={panel.mediaTypes}
        value={activeMediaType}
        onChange={panel.selectMediaType}
        label={translate('contentType', 'Payload media type')}
      />
      {!exampleIds?.length && <VariantPicker selection={panel.variantSelection} />}
      <ExampleSelector
        exampleIds={exampleIds}
        selectedIdx={panel.selectedIdx}
        onSelect={panel.selectExample}
      />
      <ExampleDescription description={selectedExample?.description} />
      {activeExampleHeaders && (
        <>
          <SampleLabel>{translate('header', 'Headers')}</SampleLabel>
          <PayloadDisplay payload={activeExampleHeaders} mediaType="application/json" />
          <SampleLabel>{translate('payload', 'Payload')}</SampleLabel>
        </>
      )}
      <PayloadDisplay
        payload={payload}
        emptyMessage="// No payload sample"
        mediaType={activeMediaType}
        encoding={content?.encoding}
        prefixEncoding={content?.prefixEncoding}
        itemEncoding={content?.itemEncoding}
        schemaId={panel.schemaId}
      />
    </CodeBlockPanel>
  );
}

const SampleLabel = styled.div`
  margin: var(--spacing-xs) var(--spacing-md);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-semibold);
`;

const SamplesPanelHeader = styled(PanelHeader)`
  font-weight: var(--font-weight-regular);
  padding: var(--spacing-sm) var(--spacing-md) var(--spacing-xs);
`;
