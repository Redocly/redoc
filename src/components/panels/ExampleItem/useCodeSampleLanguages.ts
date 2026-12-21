import { useMemo } from 'react';
import { useAtom } from 'jotai';

import type { CodeSamplePanelItem } from '../../../types/content.js';

import { filterAvailableLanguages } from '../../../services/code-samples/language-availability.js';
import { DEFAULT_LANGUAGES, getLangKey, isPayloadLanguage } from '../../../utils/languages.js';
import { languageAtom } from '../../../jotai/app.js';

const PAYLOAD_LANGUAGE = DEFAULT_LANGUAGES.find(isPayloadLanguage) ?? DEFAULT_LANGUAGES[0];

export const PAYLOAD_LANGUAGE_TAB = {
  key: PAYLOAD_LANGUAGE.key,
  lang: PAYLOAD_LANGUAGE.lang,
  title: PAYLOAD_LANGUAGE.label,
};

export type LanguageTab = { key: string; lang: string; title: string };

type CodeSampleLanguages = {
  /** Language tabs offered for this panel: never empty; only the Payload tab for a webhook. */
  languages: LanguageTab[];
  /** `x-codeSamples` limited to the configured languages. */
  filteredDefinitionSamples: CodeSamplePanelItem['definitionSamples'];
  /** One of `languages`. */
  activeTab: LanguageTab;
  setLanguage: (key: string) => void;
};

/** Which language tabs the code-sample panel offers and which one is active. */
export function useCodeSampleLanguages(
  node: CodeSamplePanelItem,
  hasPayloadData: boolean,
): CodeSampleLanguages {
  const [{ activeLanguage: globalLanguage, languages: configuredLanguages }, setLanguage] =
    useAtom(languageAtom);
  const definitionSamples = node.definitionSamples;

  const filteredDefinitionSamples = useMemo(() => {
    if (!definitionSamples?.length) return definitionSamples;
    const configuredKeys = new Set((configuredLanguages ?? []).map((l) => l.key));
    return definitionSamples.filter((ds) => configuredKeys.has(getLangKey(ds)));
  }, [definitionSamples, configuredLanguages]);

  const languages = useMemo(() => {
    const langs = (configuredLanguages ?? []).map(({ key, lang, title }) => ({
      key,
      lang,
      title,
    }));

    const filtered = langs.filter((l) => (isPayloadLanguage(l) ? hasPayloadData : !node.isWebhook));

    const defSampleKeys = new Set(filteredDefinitionSamples?.map((ds) => getLangKey(ds)) ?? []);
    const available = filterAvailableLanguages(filtered, defSampleKeys);
    if (!available.length) {
      return [langs.find(isPayloadLanguage) ?? PAYLOAD_LANGUAGE_TAB];
    }

    return available;
  }, [hasPayloadData, configuredLanguages, node.isWebhook, filteredDefinitionSamples]);

  // The preferred (global) language may not be offered here — e.g. the
  // community edition offers only payload + x-codeSamples languages.
  const activeTab = languages.find((l) => l.key === (globalLanguage || 'curl')) ?? languages[0];

  return { languages, filteredDefinitionSamples, activeTab, setLanguage };
}
