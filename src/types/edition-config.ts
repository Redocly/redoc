import type { AsyncApiConfig, GraphQLConfig, RedocConfig } from '@redocly/config';

type EnterpriseOnlyOptionKey =
  | 'licenseKey'
  | 'hideReplay'
  | 'mockServer'
  | 'corsProxyUrl'
  | 'oAuth2RedirectURI'
  | 'feedback'
  | 'hideInfoMetadata'
  | 'showSchemaCatalogLinks'
  | 'unstable_skipSamples'
  | 'unstable_externalCodeSamples';

export type EditionRedocConfig = Omit<RedocConfig, EnterpriseOnlyOptionKey>;
export type EditionAsyncApiConfig = Omit<AsyncApiConfig, EnterpriseOnlyOptionKey>;
export type EditionGraphQLConfig = Omit<GraphQLConfig, EnterpriseOnlyOptionKey>;
