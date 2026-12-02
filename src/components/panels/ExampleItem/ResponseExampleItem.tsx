import { useMemo, useCallback, useContext, type ReactElement } from 'react';

import type { ResponseExamplesPanelItem } from '../../../types/content.js';

import { PanelHeaderTitle } from '@redocly/theme/components/Panel/PanelHeaderTitle';

import { CodeBlockPanel } from '../styled.js';
import { exampleName } from '../../../services/code-samples/example-key.js';
import { panelOperation } from '../../../events/useOperationEvents.js';
import { useSelectResponseCode } from '../../ItemContent/hooks.js';
import { useExamplePanel } from './hooks.js';
import { ItemIdContext } from '../../../hooks/useDeepLinkSection.js';
import {
  VariantPicker,
  ExampleDescription,
  ExampleSelector,
  MediaTypeSelector,
  PayloadDisplay,
} from './selectors.js';
import { ResponsePanelHeader } from './styled.js';
import { ResponseCodeTabs } from '../../common/ResponseCodeTabs.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';

export function ResponseExampleItem({ node }: { node: ResponseExamplesPanelItem }): ReactElement {
  const { responseCodes } = node;
  const translate = useSpecTranslate();
  const itemId = useContext(ItemIdContext) ?? '';
  const codes = useMemo(() => responseCodes?.map((r) => r.code) ?? [], [responseCodes]);
  const selectCode = useSelectResponseCode(itemId, codes.length);
  const panel = useExamplePanel(node);
  const { responseCode, exampleIds, selectedExample } = panel;
  // A media type without schema or examples renders as "No content".
  const hasContent = !responseCodes?.length || Boolean(panel.schemaId || exampleIds?.length);
  const mediaType = panel.activeMediaType ?? 'application/json';

  const renderHeader = useCallback(() => {
    if (node.hideHeaderTitle && !responseCodes?.length) return;
    return (
      <ResponsePanelHeader>
        {!node.hideHeaderTitle && (
          <PanelHeaderTitle>
            {node.panelLabel ?? translate('response', 'Response')}
          </PanelHeaderTitle>
        )}
        {codes.length > 0 && (
          <ResponseCodeTabs codes={codes} activeCode={responseCode} onSelect={selectCode} />
        )}
      </ResponsePanelHeader>
    );
  }, [
    responseCodes,
    codes,
    responseCode,
    node.hideHeaderTitle,
    node.panelLabel,
    translate,
    selectCode,
  ]);

  if (panel.samples.length === 0 && !responseCodes?.length) {
    return <></>;
  }

  return (
    <CodeBlockPanel className="panel-response-samples" header={renderHeader} isExpandable={false}>
      <MediaTypeSelector
        mediaTypes={panel.mediaTypes}
        value={panel.activeMediaType}
        onChange={panel.selectMediaType}
        label={translate('contentType', 'Response media type')}
      />
      {!exampleIds?.length && <VariantPicker selection={panel.variantSelection} />}
      <ExampleSelector
        exampleIds={exampleIds}
        selectedIdx={panel.selectedIdx}
        onSelect={panel.selectExample}
      />
      <ExampleDescription key={selectedExample?.id} description={selectedExample?.description} />
      <PayloadDisplay
        payload={panel.payload}
        emptyMessage={
          hasContent
            ? `// ${translate('noResponseExample', 'No response sample')}`
            : translate('noResponseContent', 'No content')
        }
        mediaType={mediaType}
        encoding={panel.content?.encoding}
        prefixEncoding={panel.content?.prefixEncoding}
        itemEncoding={panel.content?.itemEncoding}
        schemaId={panel.schemaId}
        operation={panelOperation(node)}
        exampleId={selectedExample && exampleName(selectedExample)}
      />
    </CodeBlockPanel>
  );
}
