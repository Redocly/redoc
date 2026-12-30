import { useAtomValue } from 'jotai';
import { useId, useMemo } from 'react';

import type { ReactElement, ReactNode } from 'react';
import type { ExampleEntry } from '../../../types/store.js';
import type { MediaTypeContent } from '../../../types/content.js';
import type { CodeSamplesCopiedEvent } from '../../../types/events.js';
import type { SchemaVariantSelection } from './hooks.js';
import type { FormFieldEncoding } from '../../../utils/form-urlencoded.js';

import { exampleStoreAtom } from '../../../jotai/examples.js';
import { globalOptionsAtom, specTypeAtom } from '../../../jotai/store.js';
import { useHasRedocTelemetry } from '../../../contexts/telemetry.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { RESOURCES, useTelemetry } from '../../../telemetry/index.js';
import { useOperationEvents, type EventOperation } from '../../../events/useOperationEvents.js';
import { MAX_DISPLAYED_STRING_LENGTH } from '../../../constants/rendering.js';
import { MediaTypes } from '../../../constants/openapi.js';
import { schemaStoreAtom } from '../../../jotai/schema.js';
import { formDataText } from '../../../services/code-samples/multipart-params.js';
import {
  isCsvMediaType,
  isFormUrlEncodedMediaType,
  isJsonLikeMediaType,
  isSequentialMediaType,
  langFromMime,
  mediaTypeEssence,
} from '../../../utils/media-type.js';
import { StyledCodeBlock, StyledJsonViewer } from '../styled.js';
import { Markdown } from '../../common/Markdown.js';
import {
  DisabledMimeSelect,
  ExampleDescriptionWrap,
  SelectDropdownCheckmarkIcon,
  MediaTypeRow,
  SelectDropdownLabel,
  SelectDropdownMenu,
  SelectDropdownMenuItem,
  SelectDropdownTriggerButton,
  StyledSelectDropdown,
} from './styled.js';
import { DefaultMappingOptionLabel } from '../../Schema/views/DefaultMappingOptionLabel.js';
import { MenuScope, NestedPortalScope } from '../../common/BodyPortal.js';
import { jsonToXml } from '../../../utils/xml.js';
import { formUrlEncodeValue } from '../../../utils/form-urlencoded.js';
import { jsonToCsv } from '../../../utils/csv.js';
import { apiSpecType } from '../../../types/common.js';
import { isBinaryReadAsText } from '../../../utils/binary-text.js';

export function VariantPicker({
  selection,
  label,
}: {
  selection?: SchemaVariantSelection;
  label?: string;
}): ReactElement | null {
  const translate = useSpecTranslate();
  if (!selection) return null;
  const { options, activeIdx, onSelect, kind, optionMeta } = selection;
  const pickerLabel =
    label ?? (kind === 'discriminator' ? 'Discriminator' : translate('variant', 'Variant'));

  return (
    <MediaTypeRow>
      <PanelDropdownSelect
        value={String(activeIdx)}
        onChange={(value) => onSelect(Number(value))}
        label={pickerLabel}
        options={options.map((opt, idx) => {
          const meta = optionMeta[idx];
          const labelNode: ReactNode = meta?.isDefaultMapping ? (
            <DefaultMappingOptionLabel label={opt.label} />
          ) : undefined;
          return {
            key: opt.key,
            value: String(idx),
            label: opt.label,
            labelNode,
          };
        })}
      />
    </MediaTypeRow>
  );
}

export function ExampleSelector({
  exampleIds,
  selectedIdx,
  onSelect,
}: {
  exampleIds?: string[];
  selectedIdx: number;
  onSelect: (idx: number) => void;
}): ReactElement | null {
  const exampleStore = useAtomValue(exampleStoreAtom);
  const specType = useAtomValue(specTypeAtom);
  const telemetry = useTelemetry();
  const translate = useSpecTranslate();

  if (!exampleIds || exampleIds.length < 2) return null;
  const exampleLabel = translate('example', 'Example');

  const handleChange = (value: string): void => {
    const idx = Number(value);
    if (specType === apiSpecType.ASYNCAPI) {
      telemetry.sendSwitchExampleClickedMessage([
        {
          ...RESOURCES.switchExampleButton,
          index: idx,
          numberOfExamples: exampleIds.length,
        },
      ]);
    } else {
      telemetry.sendExamplesSwitcherClickedMessage([
        {
          ...RESOURCES.examplesSwitcherButton,
          exampleNumber: idx,
          totalExamples: exampleIds.length,
        },
      ]);
    }
    onSelect(idx);
  };

  return (
    <MediaTypeRow>
      <PanelDropdownSelect
        value={String(selectedIdx)}
        onChange={handleChange}
        label={exampleLabel}
        options={exampleIds.map((id, idx) => ({
          key: id,
          value: String(idx),
          label: exampleStore[id]?.summary ?? `${exampleLabel} ${idx + 1}`,
        }))}
      />
    </MediaTypeRow>
  );
}

export function MediaTypeSelector({
  mediaTypes,
  value,
  onChange,
  label,
}: {
  mediaTypes: string[];
  value?: string;
  onChange: (mt: string) => void;
  label: string;
}): ReactElement | null {
  if (mediaTypes.length === 0) return null;

  if (mediaTypes.length === 1) {
    return (
      <MediaTypeRow translate="no">
        <DisabledMimeSelect value={mediaTypes[0]} aria-label={label} disabled>
          <option value={mediaTypes[0]}>{mediaTypes[0]}</option>
        </DisabledMimeSelect>
      </MediaTypeRow>
    );
  }

  return (
    <MediaTypeRow>
      <PanelDropdownSelect
        value={value}
        onChange={onChange}
        label={label}
        options={mediaTypes.map((mt) => ({
          value: mt,
          label: mt,
          labelNode: <span translate="no">{mt}</span>,
        }))}
      />
    </MediaTypeRow>
  );
}

type PanelSelectOption = {
  value: string;
  label: string;
  labelNode?: ReactNode;
  key?: string;
};

export function PanelDropdownSelect({
  value,
  onChange,
  options,
  label,
}: {
  value?: string;
  onChange: (value: string) => void;
  options: PanelSelectOption[];
  label: string;
}): ReactElement {
  const activeOption = options.find((option) => option.value === value) ?? options[0];
  const valueId = useId();
  const labelId = useId();

  return (
    <>
      <span id={labelId} hidden>
        {label}
      </span>
      <StyledSelectDropdown
        withArrow
        alignment="start"
        portalled
        trigger={
          <SelectDropdownTriggerButton
            variant="outlined"
            size="small"
            type="button"
            aria-labelledby={`${valueId} ${labelId}`}
          >
            <SelectDropdownLabel id={valueId}>
              {activeOption?.labelNode ?? activeOption?.label}
            </SelectDropdownLabel>
          </SelectDropdownTriggerButton>
        }
      >
        <MenuScope>
          <NestedPortalScope>
            <SelectDropdownMenu>
              {options.map((option) => (
                <SelectDropdownMenuItem
                  key={option.key ?? option.value}
                  active={option.value === activeOption?.value}
                  onAction={() => onChange(option.value)}
                  suffix={
                    option.value === activeOption?.value ? (
                      <SelectDropdownCheckmarkIcon />
                    ) : undefined
                  }
                >
                  <SelectDropdownLabel>{option.labelNode ?? option.label}</SelectDropdownLabel>
                </SelectDropdownMenuItem>
              ))}
            </SelectDropdownMenu>
          </NestedPortalScope>
        </MenuScope>
      </StyledSelectDropdown>
    </>
  );
}

export function ExampleDescription({
  description,
}: {
  description?: ExampleEntry['description'];
}): ReactElement | null {
  if (!description) return null;
  return (
    <ExampleDescriptionWrap>
      <Markdown source={description} />
    </ExampleDescriptionWrap>
  );
}

export function PayloadDisplay({
  payload,
  emptyMessage = '// No sample',
  mediaType,
  encoding,
  prefixEncoding,
  itemEncoding,
  schemaId,
  snippetType = 'response',
  operation,
  exampleId,
  isRequestText = false,
}: {
  payload: unknown;
  emptyMessage?: string;
  mediaType?: string;
  encoding?: MediaTypeContent['encoding'];
  prefixEncoding?: FormFieldEncoding[];
  itemEncoding?: FormFieldEncoding;
  schemaId?: string;
  snippetType?: CodeSamplesCopiedEvent['type'];
  operation?: EventOperation;
  exampleId?: string;
  isRequestText?: boolean;
}): ReactElement {
  const { jsonSamplesExpandLevel } = useAtomValue(globalOptionsAtom);
  const schemaStore = useAtomValue(schemaStoreAtom);
  const translate = useSpecTranslate();
  const events = useOperationEvents(operation);
  const hasTelemetry = useHasRedocTelemetry();
  const copyHandler = (lang: string) =>
    operation || hasTelemetry
      ? () => events.sampleCopied({ type: snippetType, lang, mediaType, exampleId })
      : undefined;
  const xmlSource = useMemo(
    () =>
      typeof payload === 'object' &&
      payload !== null &&
      mediaType &&
      mediaTypeEssence(mediaType).includes('xml')
        ? jsonToXml(payload, {
            schema: schemaId ? schemaStore[schemaId]?.data : undefined,
            resolveSchema: (ref) => schemaStore[ref]?.data,
          })
        : undefined,
    [payload, mediaType, schemaId, schemaStore],
  );

  const isSequential = isSequentialMediaType(mediaType);
  if (payload == null || (isSequential && payload === '')) {
    return <StyledCodeBlock lang="text" source={emptyMessage} header={{ controls: false }} />;
  }

  if (isBinaryReadAsText(payload)) {
    const note = translate('binaryContent', 'Binary content, no preview');
    return (
      <StyledCodeBlock
        lang="text"
        source={`// ${note}${mediaType ? ` (${mediaType})` : ''}`}
        header={{ controls: false }}
      />
    );
  }

  const isJsonLike = isJsonLikeMediaType(mediaType);

  if (isJsonLike && !isSequential) {
    const jsonStart = isRequestText ? /^[{["]/ : /^[{[]/;
    const data =
      typeof payload === 'string' ? (tryParseJson(payload, jsonStart) ?? payload) : payload;
    return (
      <StyledJsonViewer
        data={data}
        expandLevel={jsonSamplesExpandLevel}
        maxStringLength={MAX_DISPLAYED_STRING_LENGTH}
        onCopyClick={copyHandler('json')}
      />
    );
  }

  if (typeof payload === 'object' && payload !== null) {
    if (xmlSource !== undefined) {
      return (
        <StyledCodeBlock
          lang="xml"
          source={xmlSource}
          highlightedHtml={escapeHtml(xmlSource)}
          header={{
            className: 'code-block-header',
            controls: { copy: { onClick: copyHandler('xml') } },
          }}
        />
      );
    }
    if (isFormUrlEncodedMediaType(mediaType)) {
      return (
        <StyledCodeBlock
          lang="text"
          source={formUrlEncodeValue(payload, encoding)}
          header={{
            className: 'code-block-header',
            controls: { copy: { onClick: copyHandler('text') } },
          }}
        />
      );
    }
    if (mediaType && mediaTypeEssence(mediaType) === MediaTypes.MULTIPART) {
      const source = formDataText(payload, {
        encoding,
        prefixEncoding,
        itemEncoding,
        schema: schemaId ? schemaStore[schemaId]?.data : undefined,
        resolveSchema: (ref) => schemaStore[ref]?.data,
      });
      if (source !== undefined) {
        return (
          <StyledCodeBlock
            lang="multipart-mixed"
            source={source}
            header={{
              className: 'code-block-header',
              controls: { copy: { onClick: copyHandler('multipart-mixed') } },
            }}
          />
        );
      }
    }
    if (isCsvMediaType(mediaType)) {
      const csvSource = jsonToCsv(payload);
      if (csvSource !== undefined) {
        return (
          <StyledCodeBlock
            lang="text"
            source={csvSource}
            header={{
              className: 'code-block-header',
              controls: { copy: { onClick: copyHandler('text') } },
            }}
          />
        );
      }
    }
    if (isSequential || (mediaType && !isJsonLike)) {
      const source = JSON.stringify(payload, null, 2);
      return (
        <StyledCodeBlock
          lang={langFromMime(mediaType)}
          source={source}
          header={{
            className: 'code-block-header',
            controls: { copy: { onClick: copyHandler(langFromMime(mediaType)) } },
          }}
        />
      );
    }
    return (
      <StyledJsonViewer
        data={payload}
        expandLevel={jsonSamplesExpandLevel}
        maxStringLength={MAX_DISPLAYED_STRING_LENGTH}
        onCopyClick={copyHandler('json')}
      />
    );
  }

  const defaultLang = mediaType ? langFromMime(mediaType) : 'text';
  return (
    <StyledCodeBlock
      lang={defaultLang}
      source={String(payload)}
      maxDisplayLength={MAX_DISPLAYED_STRING_LENGTH}
      header={{
        className: 'code-block-header',
        controls: { copy: { onClick: copyHandler(defaultLang) } },
      }}
    />
  );
}

function tryParseJson(value: string, jsonStart: RegExp): unknown {
  const trimmed = value.trim();
  if (!jsonStart.test(trimmed)) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
