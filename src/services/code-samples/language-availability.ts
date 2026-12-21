import { isPayloadLanguage } from '../../utils/languages.js';

/** Community edition: only the payload tab and languages with spec-provided `x-codeSamples` are offered. */
export function filterAvailableLanguages<L extends { key: string; lang: string }>(
  languages: L[],
  definitionSampleKeys: Set<string>,
): L[] {
  return languages.filter((l) => isPayloadLanguage(l) || definitionSampleKeys.has(l.key));
}
