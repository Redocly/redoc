import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';

import type { ReactNode } from 'react';
import type { CodeSamplePanelItem } from '../../../../types/content.js';

const mocks = vi.hoisted(() => ({
  useExamplePanelMock: vi.fn(),
  setLanguageMock: vi.fn(),
  languageStateValue: {
    activeLanguage: 'payload',
    languages: [{ key: 'payload', lang: 'json', title: 'Payload' }] as Array<{
      key: string;
      lang: string;
      title: string;
    }>,
  },
  codeSamplesValue: undefined as
    | undefined
    | {
        withOAuth2Call?: boolean;
        skipOptionalParameters?: boolean;
        languages?: { lang: string }[];
      },
  exampleStoreValue: {} as Record<
    string,
    { id: string; key?: string; value?: unknown; description?: string }
  >,
  // Minimal reactive stand-in for itemStoreAtom/itemStoreFieldAtom so the
  // shared activeExampleKey round-trip (a key set elsewhere → panel selection) works.
  itemStoreState: { activeExampleKey: '' } as Record<string, unknown>,
  itemStoreListeners: new Set<() => void>(),
  setItemStoreState(update: unknown) {
    mocks.itemStoreState = { ...mocks.itemStoreState, ...(update as Record<string, unknown>) };
    mocks.itemStoreListeners.forEach((listener) => listener());
  },
  atoms: {
    languageAtom: { id: 'languageAtom' },
    environmentAtom: { id: 'environmentAtom' },
    globalOptionsAtom: { id: 'globalOptionsAtom' },
    storeAtom: { id: 'storeAtom' },
    exampleStoreAtom: { id: 'exampleStoreAtom' },
  },
  storeValue: {} as { servers?: { url: string }[] },
}));

vi.mock('jotai', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    atom: () => ({ id: 'mockAtom' }),
    useSetAtom: (atom: unknown) =>
      (atom as { id?: string }).id === 'itemStoreAtom' ? mocks.setItemStoreState : vi.fn(),
    useAtom: (atom: unknown) => {
      const atomId = (atom as { id?: string }).id;
      if (atomId === 'languageAtom') {
        return [mocks.languageStateValue, mocks.setLanguageMock] as const;
      }
      return [undefined, vi.fn()] as const;
    },
    useAtomValue: (atom: unknown) => {
      const atomId = (atom as { id?: string }).id;
      if (atomId?.startsWith('itemStoreField:')) {
        const key = atomId.slice('itemStoreField:'.length);
        // eslint-disable-next-line react-hooks/rules-of-hooks -- stable per call site
        return useSyncExternalStore(
          (listener) => {
            mocks.itemStoreListeners.add(listener);
            return () => mocks.itemStoreListeners.delete(listener);
          },
          () => mocks.itemStoreState[key],
        );
      }
      if (atomId === 'globalOptionsAtom') {
        return {
          codeSamples: mocks.codeSamplesValue ?? {},
          generatedSamplesMaxDepth: 2,
          downloadUrls: mocks.downloadUrlsValue,
        };
      }
      if (atomId === 'exampleStoreAtom') {
        return mocks.exampleStoreValue;
      }
      if (atomId === 'storeAtom') {
        return mocks.storeValue;
      }
      if (atomId === 'environmentAtom') {
        return [{}];
      }
      return undefined;
    },
  };
});

vi.mock('../../../../jotai/itemStore.js', () => ({
  itemStoreAtom: () => ({ id: 'itemStoreAtom' }),
  itemStoreFieldAtom: ({ key }: { key: string }) => ({ id: `itemStoreField:${key}` }),
}));

vi.mock('../../../../hooks/usePartContentTypes.js', () => ({
  usePanelWithPartContentTypes: (node: unknown) => node,
}));

vi.mock('../../../../jotai/examples.js', () => ({
  exampleStoreAtom: mocks.atoms.exampleStoreAtom,
}));

vi.mock('../../../../jotai/app.js', () => ({
  languageAtom: mocks.atoms.languageAtom,
  environmentAtom: mocks.atoms.environmentAtom,
  getLangKey: ({ lang, label }: { lang?: string; label?: string } = {}) => {
    const raw = (label || lang || '').toLowerCase();
    const map: Record<string, string> = {
      'node.js': 'node',
      'java8+apache': 'java8',
      'c#': 'csharp',
      'c#+newtonsoft': 'csharpnewtonsoft',
      payload: 'json',
    };
    return map[raw] ?? raw;
  },
}));

vi.mock('../../../../jotai/store.js', () => ({
  globalOptionsAtom: mocks.atoms.globalOptionsAtom,
  storeAtom: mocks.atoms.storeAtom,
  specTypeAtom: { id: 'specTypeAtom' },
}));

vi.mock('../../../../hooks/useTranslate.js', () => ({
  useSpecTranslate: () => (_key: string, fallback?: string) => fallback ?? '',
}));

vi.mock('../hooks.js', () => ({
  useExamplePanel: (...args: unknown[]) => mocks.useExamplePanelMock(...args),
}));

vi.mock('../../styled.js', () => ({
  CodeBlockPanel: ({
    children,
    footer,
    header,
  }: {
    children: ReactNode;
    footer?: ReactNode;
    header?: () => ReactNode;
  }) => (
    <div>
      {header?.()}
      <div data-testid="code-block-panel-body">{children}</div>
      <div data-testid="code-block-panel-footer">{footer}</div>
    </div>
  ),
  StyledCodeBlock: ({ lang, source }: { lang?: string; source?: string }) => (
    <div data-testid="styled-code-block" data-lang={lang} data-source={source} />
  ),
}));

vi.mock('../../LanguageItem/LanguageDropdown.js', () => ({
  LanguageDropdown: () => <div data-testid="language-dropdown" />,
}));

vi.mock('../styled.js', () => ({
  StyledPanelHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MediaTypeRow: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ResponsePanelHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('../ServerDropdown.js', () => ({
  ServerDropdown: ({ servers }: { servers: { url: string }[] }) => (
    <div data-testid="server-dropdown" data-urls={servers.map((s) => s.url).join(' ')} />
  ),
}));

vi.mock('../selectors.js', () => ({
  VariantPicker: () => <div data-testid="variant-picker" />,
  ExampleSelector: ({
    exampleIds,
    selectedIdx,
    onSelect,
  }: {
    exampleIds?: string[];
    selectedIdx: number;
    onSelect: (idx: number) => void;
  }) => (
    <div data-testid="example-selector" data-selected-idx={selectedIdx}>
      {exampleIds?.map((id, idx) => (
        <button key={id} data-testid={`select-example-${idx}`} onClick={() => onSelect(idx)} />
      ))}
    </div>
  ),
  MediaTypeSelector: () => <div data-testid="media-type-selector" />,
  PanelDropdownSelect: () => <div data-testid="panel-dropdown-select" />,
  ExampleDescription: ({ description }: { description?: string }) => (
    <div data-testid="example-description" data-description={description} />
  ),
  PayloadDisplay: () => <div data-testid="payload-display" />,
}));

import { CodeSampleItem } from '../CodeSampleItem.js';
import { panelKind } from '../../../../types/common.js';
import { examplePanel } from './__mocks__/example-panel.js';

beforeEach(() => {
  mocks.itemStoreState = { activeExampleKey: '' };
  mocks.itemStoreListeners.clear();
});

function makeNode(overrides: Partial<CodeSamplePanelItem> = {}): CodeSamplePanelItem {
  return {
    kind: panelKind.CODE_SAMPLE,
    examples: [],
    source: {
      kind: panelKind.CODE_SAMPLE,
      operationType: 'http',
      method: 'POST',
      path: '/widgets',
      servers: [{ url: 'https://example.com' }],
      parameters: {
        path: [],
        query: [],
        querystring: [],
        header: [],
        cookie: [],
      },
      security: [],
    },
    ...overrides,
  };
}

describe('CodeSampleItem servers', () => {
  beforeEach(() => {
    mocks.useExamplePanelMock.mockReturnValue(examplePanel());
    mocks.storeValue = { servers: [{ url: 'https://doc.example.com' }] };
  });

  const dropdownUrls = (node: CodeSamplePanelItem) =>
    render(<CodeSampleItem node={node} />)
      .getByTestId('server-dropdown')
      .getAttribute('data-urls');

  it('lists the document servers of the store when the panel has none of its own', () => {
    expect(dropdownUrls(makeNode())).toBe('https://doc.example.com');
  });

  it('lists the servers of the panel when it has its own', () => {
    expect(dropdownUrls(makeNode({ servers: [{ url: 'https://op.example.com' }] }))).toBe(
      'https://op.example.com',
    );
  });

  it('lists no servers for a webhook', () => {
    expect(dropdownUrls(makeNode({ isWebhook: true }))).toBe('');
  });
});

describe('CodeSampleItem variant picker vs spec-provided examples', () => {
  const variantSelection = {
    options: [{ key: 'a', label: 'A' }],
    activeIdx: 0,
    onSelect: vi.fn(),
    kind: 'discriminator' as const,
    optionMeta: [{}],
  };

  function panelWith(exampleIds: string[] | undefined) {
    return examplePanel({ schemaId: 'schema.base', exampleIds, variantSelection });
  }

  it('hides the discriminator picker when the spec provides its own examples (legacy behavior)', () => {
    mocks.useExamplePanelMock.mockReturnValue(panelWith(['ex-1', 'ex-2']));

    const { queryByTestId } = render(<CodeSampleItem node={makeNode()} />);

    expect(queryByTestId('variant-picker')).toBeNull();
    expect(queryByTestId('example-selector')).toBeTruthy();
  });

  it('shows the discriminator picker when samples are generated (no spec examples)', () => {
    mocks.useExamplePanelMock.mockReturnValue(panelWith(undefined));

    const { queryByTestId } = render(<CodeSampleItem node={makeNode()} />);

    expect(queryByTestId('variant-picker')).toBeTruthy();
  });
});

describe('CodeSampleItem payload example description', () => {
  beforeEach(() => {
    mocks.languageStateValue = {
      activeLanguage: 'payload',
      languages: [{ key: 'payload', lang: 'json', title: 'Payload' }],
    };
  });

  it('renders the description of the selected example and hands a pick to the panel state', () => {
    const selectExample = vi.fn();
    mocks.useExamplePanelMock.mockReturnValue(
      examplePanel({
        exampleIds: ['ex-win', 'ex-loss'],
        selectedIdx: 1,
        selectedExample: {
          id: 'ex-loss',
          key: 'losing',
          value: {},
          description: 'This is a **fictional** loss.',
        },
        selectExample,
      }),
    );
    const { getByTestId } = render(<CodeSampleItem node={makeNode()} />);

    expect(getByTestId('example-description').getAttribute('data-description')).toBe(
      'This is a **fictional** loss.',
    );

    fireEvent.click(getByTestId('select-example-0'));

    expect(selectExample).toHaveBeenCalledWith(0);
  });
});
