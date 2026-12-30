import type { RawApiDocsOptions } from './api.js';
import type { SpecEntry } from './types';

export const defaultDownloadUrls = [
  { url: 'http://redocly.com/definition.yaml', title: 'definition.yaml' },
  { url: 'http://redocly.com/definition.json', title: 'definition.json' },
] as const;

export const defaultOptions: Partial<RawApiDocsOptions> = {
  hideDownloadButtons: false,
  downloadUrls: [...defaultDownloadUrls],
};

const DARK_CARDS_CSS = `html:root {
  --panel-samples-bg-color: rgb(17, 23, 26);
  --panel-samples-heading-bg-color: rgb(17, 23, 26);
  --panel-samples-body-bg-color: rgb(17, 23, 26);
  --panel-samples-text-color: rgb(255, 255, 255);
  --panel-samples-heading-text-color: rgb(255, 255, 255);
  --panel-samples-body-text-color: rgb(207, 216, 220);
  --panel-samples-content-color: rgb(255, 255, 255);
  --panel-samples-code-block-text-color: rgb(207, 216, 221);
  --panel-samples-code-block-string-color: rgb(144, 194, 252);
  --panel-samples-dropdown-bg-color: rgb(38, 50, 56);
  --panel-samples-dropdown-color: rgb(254, 254, 254);
  --panel-samples-dropdown-menu-bg-color: rgb(38, 50, 56);
  --panel-samples-dropdown-menu-text-color: rgb(254, 254, 254);
  --panel-samples-table-bg-color: rgb(17, 23, 26);
  --panel-samples-table-text-color: rgb(207, 216, 220);
}`;

export const specs: SpecEntry[] = [
  { basePath: '/openapi', type: 'openapi', fixture: 'cafe' },
  { basePath: '/description-links', type: 'openapi', fixture: 'description-links' },
  { basePath: '/security-tabs', type: 'openapi' },
  { basePath: '/cafe', type: 'openapi' },
  { basePath: '/complex', type: 'openapi' },
  { basePath: '/discriminator-test', type: 'openapi' },
  { basePath: '/oneof-anyof-test', type: 'openapi' },
  { basePath: '/expand-all-test', type: 'openapi' },
  { basePath: '/page-translation', type: 'openapi' },
  { basePath: '/page-translation-asyncapi', type: 'asyncapi' },
  { basePath: '/oneof-recursion', type: 'openapi' },
  { basePath: '/circular', type: 'openapi', fixture: 'openapi-3-circular' },
  { basePath: '/openapi-3-2', type: 'openapi' },
  { basePath: '/malformed', type: 'openapi' },
  { basePath: '/malformed-asyncapi', type: 'asyncapi' },
  { basePath: '/streaming-test-cases', type: 'openapi' },
  { basePath: '/sync-section', type: 'openapi' },
  { basePath: '/theme', type: 'openapi', fixture: 'cafe' },
  { basePath: '/menu', type: 'openapi', fixture: 'menu' },
  {
    basePath: '/schema-definition-markdoc',
    type: 'openapi',
    fixture: 'schema-definition-markdoc',
  },
  { basePath: '/menu-with-tags', type: 'openapi', fixture: 'menu-with-tags' },
  {
    basePath: '/menu-with-tag-groups',
    type: 'openapi',
    fixture: 'menu-with-tag-groups',
  },
  {
    basePath: '/theme-colors-primary',
    type: 'openapi',
    fixture: 'cafe',
    css: `html:root {
      --text-color-primary: #f66;
      --color-primary-500: red;
      --link-color-primary: var(--color-primary-500);
      --link-hover-text-color: var(--color-primary-100);
    }`,
  },
  { basePath: '/schema-nested-levels', type: 'openapi' },
  {
    basePath: '/theme-schema-nested-levels',
    type: 'openapi',
    fixture: 'schema-nested-levels',
    css: `html:root {
      --schema-nested-level-1-color: rgb(1, 2, 3);
    }`,
  },
  {
    basePath: '/theme-samples-code',
    type: 'openapi',
    fixture: 'cafe',
    css: `html:root {
      --panel-samples-code-block-bg-color: rgb(1, 2, 3);
      --panel-samples-bg-color: rgb(17, 23, 26);
      --panel-samples-text-color: rgb(255, 255, 255);
      --panel-samples-content-color: rgb(255, 255, 255);
      --dropdown-menu-bg-color: rgb(255, 250, 240);
      --dropdown-menu-text-color: rgb(90, 40, 10);
    }
    .panel-response-samples {
      --code-block-tokens-property-string-color: rgb(4, 5, 6);
      --button-color: rgb(7, 8, 9);
    }`,
  },
  {
    basePath: '/theme-samples-dark',
    type: 'openapi',
    fixture: 'cafe',
    css: DARK_CARDS_CSS,
  },
  {
    basePath: '/theme-samples-dark-asyncapi',
    type: 'asyncapi',
    fixture: 'asyncapi',
    css: DARK_CARDS_CSS,
  },
  {
    basePath: '/theme-samples-dark-mcp',
    type: 'openapi',
    fixture: 'mcp-server',
    css: DARK_CARDS_CSS,
  },
  {
    basePath: '/theme-middle-panel',
    type: 'openapi',
    fixture: 'cafe',
    css: `html:root {
      --samples-panel-block-background-color: #1f2933;
      --samples-panel-width: 40%;
      --layout-middle-panel-large-max-width: 750px;
      --layout-three-panel-large-max-width: 80%;
      --samples-panel-gap: 40px;
    }`,
  },
  {
    basePath: '/asyncapi',
    type: 'asyncapi',
    options: {
      downloadUrls: [
        { url: 'http://redocly.com/definition.yaml', title: 'asyncapi.yaml' },
        { url: 'http://redocly.com/definition.json', title: 'asyncapi.json' },
      ],
    },
  },
  {
    basePath: '/asyncapi-amqp',
    type: 'asyncapi',
    fixture: 'asyncapi-amqp',
  },
  {
    basePath: '/asyncapi-oneof',
    type: 'asyncapi',
    fixture: 'asyncapi',
    options: { jsonSamplesExpandLevel: 'all' },
  },
  {
    basePath: '/grpc',
    type: 'grpc',
    fixture: 'cafe-grpc/cafe',
    options: {
      servers: [
        { url: 'grpc://localhost:50051', description: 'Local' },
        { url: 'grpcs://grpc.cafe.example.com:443', description: 'Production' },
      ],
    },
  },
];
