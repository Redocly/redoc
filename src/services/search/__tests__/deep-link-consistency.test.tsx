import { describe, it, expect, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { ReactElement } from 'react';
import type { GlobalStoreAtom } from '../../../jotai/store.js';
import type { ApiItem, SchemaEntry } from '../../../types/store.js';
import type { ContainerNode, ItemContentNode } from '../../../types/content.js';
import type { ApiDocsOptions } from '../../../types/options.js';
import type { Node } from '@redocly/markdoc';

import { contentType, itemVariant, nodeTypes, panelKind } from '../../../types/common.js';
import { globalStoreAtom } from '../../../jotai/store.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { MarkdownAdapterProvider } from '../../../contexts/markdownAdapter.js';
import { createMarkdocAdapter } from '../../../components/markdoc/markdocAdapter.js';
import { SchemaView } from '../../../components/Schema/SchemaView.js';
import { ParametersSection } from '../../../components/ItemContent/sections/ParametersSection.js';
import { ResponsesSection } from '../../../components/ItemContent/sections/ResponsesSection.js';
import { BodySection } from '../../../components/ItemContent/sections/BodySection.js';
import { CallbacksSection } from '../../../components/ItemContent/sections/CallbacksSection.js';
import { MessagesSection } from '../../../components/ItemContent/sections/MessagesSection.js';
import { McpTool } from '../../../components/Mcp/McpTool.js';
import { McpPrompt } from '../../../components/Mcp/McpPrompt.js';
import { DeepLinkSectionContext, ItemIdContext } from '../../../hooks/useDeepLinkSection.js';
import { deepLinkToId } from '../../../utils/deep-link.js';
import { ApiDocsSearchIndexer } from '../indexer/index.js';
import { collected } from './collected.js';

const DOCUMENT = {
  openapi: '3.1.0',
  components: {
    schemas: {
      Pet: {
        type: 'object',
        required: ['name', 'photoUrls'],
        discriminator: {
          propertyName: 'petType',
          mapping: {
            cat: '#/components/schemas/Cat',
            dog: '#/components/schemas/Dog',
          },
        },
        properties: {
          petType: { type: 'string', description: 'Kind of pet' },
          name: { type: 'string', description: 'The name given to a pet' },
          photoUrls: {
            type: 'array',
            description: 'The list of URL to a cute photos featuring pet',
            items: { type: 'string' },
          },
          tags: {
            type: 'array',
            description: 'Tags attached to the pet',
            items: { $ref: '#/components/schemas/Tag' },
          },
          origin: {
            description: 'Where the pet came from',
            oneOf: [
              {
                type: 'object',
                title: 'Shelter',
                properties: { shelterName: { type: 'string', description: 'Shelter name' } },
              },
              {
                type: 'object',
                title: 'Breeder',
                properties: {
                  kennels: {
                    type: 'array',
                    description: 'Kennels the breeder runs',
                    items: {
                      type: 'object',
                      properties: { code: { type: 'string', description: 'Kennel code' } },
                    },
                  },
                },
              },
            ],
          },
        },
      },
      Cat: {
        allOf: [
          { $ref: '#/components/schemas/Pet' },
          {
            type: 'object',
            properties: {
              huntingSkill: { type: 'string', description: 'The measured skill for hunting' },
            },
          },
        ],
      },
      Dog: {
        allOf: [
          { $ref: '#/components/schemas/Pet' },
          {
            type: 'object',
            properties: { packSize: { type: 'integer', description: 'The size of the pack' } },
          },
        ],
      },
      Tag: {
        type: 'object',
        properties: { name: { type: 'string', description: 'Tag name' } },
      },
      LimitParam: { type: 'integer', description: 'Rate limit ceiling' },
      XmlBody: {
        type: 'object',
        properties: { xmlEnvelope: { type: 'string', description: 'XML-only wrapper' } },
      },
      ResponseHeaders: {
        type: 'object',
        properties: {
          'X-Rate-Limit': { type: 'integer', description: 'Calls left in the window' },
        },
      },
    },
  },
};

const BASE_PATH = '/docs';
const ITEM_ID = '/docs/pet/updatepet';
const ROOT_SCHEMA_ID = 'components/schemas/Pet';

function storeOf(schemas: Record<string, Record<string, unknown>>): Record<string, SchemaEntry> {
  return Object.fromEntries(
    Object.entries(schemas).map(([name, data]) => [
      `components/schemas/${name}`,
      { id: name, kind: 'json-schema', data },
    ]),
  );
}

const SCHEMA_STORE = storeOf(DOCUMENT.components.schemas);

function indexRequestBodyFields(
  schemaStore = SCHEMA_STORE,
  document: Record<string, unknown> = DOCUMENT,
  schemaId = ROOT_SCHEMA_ID,
): Array<{ name: string; deepLink: string }> {
  const indexer = collected(
    new ApiDocsSearchIndexer({
      basePath: BASE_PATH,
      store: { schemaStore: schemaStore },
      document: document,
    }),
  );
  indexer.addItem({
    type: 'link',
    label: 'Update an existing pet',
    link: ITEM_ID,
    content: {
      contentType: contentType.ITEM,
      children: [
        {
          nodeType: nodeTypes.ITEM,
          variant: 'body',
          parameters: [],
          mediaTypeSchemas: { 'application/json': { schemaId } },
        },
      ],
    },
  } as unknown as ApiItem);

  const [doc] = indexer.getResult();
  return (doc.parameters ?? [])
    .filter((param) => param.deepLink)
    .map((param) => ({ name: param.name as string, deepLink: param.deepLink as string }));
}

function renderAtHash(
  hash: string,
  ui?: ReactElement,
  storeExtras: Partial<GlobalStoreAtom['store']> = {},
): HTMLElement {
  window.location.hash = hash;
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items: [],
    store: {
      schemaStore: SCHEMA_STORE,
      exampleStore: {},
      securitySchemeStore: {},
      ...storeExtras,
    },
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      maxDisplayedEnumValues: 10,
      basePath: BASE_PATH,
      schemasExpansionLevel: 'all',
      markdownParser: (
        source: string,
        _?: Partial<Pick<ApiDocsOptions, 'sanitize'>>,
      ): Node | Node[] | undefined => ({ type: 'text', attributes: { content: source } }) as Node,
    }),
  });

  const wrapped: ReactElement = (
    <MemoryRouter initialEntries={[{ pathname: ITEM_ID, hash }]}>
      <JotaiProvider store={jotaiStore}>
        <MarkdownAdapterProvider value={createMarkdocAdapter()}>
          <ItemIdContext.Provider value={ITEM_ID}>
            {ui ?? (
              <DeepLinkSectionContext.Provider value={{ t: 'request' }}>
                <SchemaView schemaId={ROOT_SCHEMA_ID} level={1} expandByDefault />
              </DeepLinkSectionContext.Provider>
            )}
          </ItemIdContext.Provider>
        </MarkdownAdapterProvider>
      </JotaiProvider>
    </MemoryRouter>
  );

  return render(wrapped).container;
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

function discriminator(propertyName: string, mapping: Record<string, string>) {
  return {
    propertyName,
    mapping: Object.fromEntries(
      Object.entries(mapping).map(([value, name]) => [value, ref(name).$ref]),
    ),
  };
}

function indexBodyFields(
  schemas: Record<string, Record<string, unknown>>,
  root: string,
): Array<{ name: string; deepLink: string }> {
  return indexRequestBodyFields(
    storeOf(schemas),
    { ...DOCUMENT, components: { schemas } },
    `components/schemas/${root}`,
  );
}

function unrenderedFieldIds(
  fields: Array<{ deepLink: string }>,
  schemas: Record<string, Record<string, unknown>>,
  root: string,
): string[] {
  return fields
    .map(({ deepLink }) => deepLinkToId(deepLink))
    .filter((targetId) => {
      const container = renderAtHash(
        `#${targetId}`,
        <DeepLinkSectionContext.Provider value={{ t: 'request' }}>
          <SchemaView schemaId={`components/schemas/${root}`} level={1} expandByDefault />
        </DeepLinkSectionContext.Provider>,
        { schemaStore: storeOf(schemas) },
      );
      return !Array.from(container.querySelectorAll('[id]')).some((el) => el.id === targetId);
    });
}

const requestLink = (suffix: string): string => `/pet/updatepet#pet/updatepet/t=request&${suffix}`;

describe('search deep links resolve to rendered field ids', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it.each(indexRequestBodyFields())(
    'lands on $name',
    ({ deepLink }: { name: string; deepLink: string }) => {
      const targetId = deepLinkToId(deepLink);
      const container = renderAtHash(`#${targetId}`);

      const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      expect(rendered).toContain(targetId);
    },
  );

  it.each(['query', 'path', 'headers', 'cookies', 'querystring', 'parameters'] as const)(
    'lands on a %s parameter field',
    (variant) => {
      const paramsNode = {
        nodeType: nodeTypes.ITEM,
        variant,
        parameters: [
          {
            name: 'X-Rate-Limit',
            description: 'Rate limit',
            schemaId: 'components/schemas/LimitParam',
            required: true,
          },
        ],
      } as unknown as ItemContentNode;

      const indexer = collected(
        new ApiDocsSearchIndexer({
          basePath: BASE_PATH,
          store: { schemaStore: SCHEMA_STORE },
          document: DOCUMENT,
        }),
      );
      indexer.addItem({
        type: 'link',
        label: 'Update an existing pet',
        link: ITEM_ID,
        content: { contentType: contentType.ITEM, children: [paramsNode] },
      } as unknown as ApiItem);

      const [doc] = indexer.getResult();
      const param = (doc.parameters ?? []).find((p) => p.name === 'X-Rate-Limit');
      const targetId = deepLinkToId(param?.deepLink ?? '');
      expect(targetId).not.toBe('');

      const container = renderAtHash(`#${targetId}`, <ParametersSection node={paramsNode} />);
      const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      expect(rendered).toContain(targetId);
    },
  );

  it('lands on response body fields, second-media-type fields, and response headers', () => {
    const responsesNode = {
      nodeType: nodeTypes.ITEM,
      variant: 'responses',
      responses: [
        {
          code: '200',
          mediaTypeContent: {
            'application/json': { schemaId: 'components/schemas/Tag' },
            'application/xml': { schemaId: 'components/schemas/XmlBody' },
          },
          headerSchemaId: 'components/schemas/ResponseHeaders',
        },
      ],
    } as unknown as ItemContentNode;

    const indexer = collected(
      new ApiDocsSearchIndexer({
        basePath: BASE_PATH,
        store: { schemaStore: SCHEMA_STORE },
        document: DOCUMENT,
      }),
    );
    indexer.addItem({
      type: 'link',
      label: 'Update an existing pet',
      link: ITEM_ID,
      content: { contentType: contentType.ITEM, children: [responsesNode] },
    } as unknown as ApiItem);

    const [doc] = indexer.getResult();
    const fieldParams = (doc.parameters ?? []).filter(
      (p) => p.deepLink && String(p.place).endsWith('fields'),
    );
    const headerParams = (doc.parameters ?? []).filter(
      (p) => p.deepLink && String(p.place).endsWith('headers'),
    );
    expect(fieldParams.map((p) => p.name)).toEqual(expect.arrayContaining(['name', 'xmlEnvelope']));
    expect(headerParams.map((p) => p.name)).toEqual(['X-Rate-Limit']);

    for (const param of [...fieldParams, ...headerParams]) {
      const targetId = deepLinkToId(param.deepLink as string);
      const container = renderAtHash(`#${targetId}`, <ResponsesSection node={responsesNode} />);
      const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      expect(rendered).toContain(targetId);
    }
  });

  it('lands on request body fields of every media type', () => {
    const bodyNode = {
      nodeType: nodeTypes.ITEM,
      variant: 'body',
      mediaTypeSchemas: {
        'application/json': { schemaId: 'components/schemas/Tag' },
        'application/xml': { schemaId: 'components/schemas/XmlBody' },
      },
    } as unknown as ItemContentNode;

    const indexer = collected(
      new ApiDocsSearchIndexer({
        basePath: BASE_PATH,
        store: { schemaStore: SCHEMA_STORE },
        document: DOCUMENT,
      }),
    );
    indexer.addItem({
      type: 'link',
      label: 'Update an existing pet',
      link: ITEM_ID,
      content: { contentType: contentType.ITEM, children: [bodyNode] },
    } as unknown as ApiItem);

    const [doc] = indexer.getResult();
    const fieldParams = (doc.parameters ?? []).filter((p) => p.deepLink);
    expect(fieldParams.map((p) => p.name)).toEqual(expect.arrayContaining(['name', 'xmlEnvelope']));

    for (const param of fieldParams) {
      const targetId = deepLinkToId(param.deepLink as string);
      const container = renderAtHash(`#${targetId}`, <BodySection node={bodyNode} />);
      const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      expect(rendered).toContain(targetId);
    }
  });

  it('lands on callback parameters, body fields, and response fields', async () => {
    const callbackNode = {
      nodeType: nodeTypes.ITEM,
      variant: 'callback',
      callback: {
        httpVerb: 'post',
        pathName: '{$request.body#/callbackUrl}',
        summary: 'Job completed callback',
        callbackName: 'jobCompleted',
        callbackId: 'jobCompleted/post',
        contentChildren: [
          {
            nodeType: nodeTypes.ITEM,
            variant: 'query',
            parameters: [
              {
                name: 'verbose',
                description: 'Verbose flag',
                schemaId: 'components/schemas/LimitParam',
              },
            ],
          },
          {
            nodeType: nodeTypes.ITEM,
            variant: 'body',
            mediaTypeSchemas: { 'application/json': { schemaId: 'components/schemas/Tag' } },
          },
          {
            nodeType: nodeTypes.ITEM,
            variant: 'responses',
            responses: [
              {
                code: '200',
                description: 'OK',
                mediaTypeContent: { 'application/json': { schemaId: 'components/schemas/Tag' } },
              },
            ],
          },
        ],
      },
    } as unknown as ItemContentNode;

    const indexer = collected(
      new ApiDocsSearchIndexer({
        basePath: BASE_PATH,
        store: { schemaStore: SCHEMA_STORE },
        document: DOCUMENT,
      }),
    );
    indexer.addItem({
      type: 'link',
      label: 'Update an existing pet',
      link: ITEM_ID,
      content: { contentType: contentType.ITEM, children: [callbackNode] },
    } as unknown as ApiItem);

    const [doc] = indexer.getResult();
    const byName = Object.fromEntries(
      (doc.parameters ?? []).map((p) => [`${p.place}:${p.name}`, p]),
    );
    const link = (suffix: string): string => `/pet/updatepet#pet/updatepet/${suffix}`;

    expect(byName['callback:jobCompleted']?.deepLink).toBe(link('callbacks/jobcompleted/post'));
    expect(byName['callback response 200:200']?.deepLink).toBe(
      link('callbacks/jobcompleted/post/response&c=200'),
    );

    const fieldParams = [
      byName['callback query parameters:verbose'],
      byName['callback request fields:name'],
      byName['callback response 200 fields:name'],
    ];
    for (const param of fieldParams) {
      expect(param?.deepLink).toBeTruthy();
      const targetId = deepLinkToId(param?.deepLink as string);
      const container = renderAtHash(`#${targetId}`, <CallbacksSection node={callbackNode} />);
      // The callback panel expands from the hash via an effect + item store write.
      await waitFor(() => {
        const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
        expect(rendered).toContain(targetId);
      });
    }
  });

  it('lands on schema definition page fields (pathOnly anchors)', () => {
    const indexer = collected(
      new ApiDocsSearchIndexer({
        basePath: BASE_PATH,
        store: { schemaStore: SCHEMA_STORE },
        document: DOCUMENT,
      }),
    );
    indexer.addItem({
      type: 'link',
      label: 'Pet',
      link: ITEM_ID,
      content: {
        contentType: contentType.ITEM,
        itemVariant: itemVariant.SCHEMA,
        meta: { name: 'Pet' },
        children: [],
      },
    } as unknown as ApiItem);

    const [doc] = indexer.getResult();
    const fieldParams = (doc.parameters ?? []).filter((p) => p.deepLink);
    expect(fieldParams.map((p) => p.name)).toEqual(expect.arrayContaining(['petType', 'name']));

    for (const param of fieldParams) {
      const targetId = deepLinkToId(param.deepLink as string);
      const container = renderAtHash(
        `#${targetId}`,
        <DeepLinkSectionContext.Provider value={{ pathOnly: true }}>
          <SchemaView schemaId={ROOT_SCHEMA_ID} level={1} expandByDefault />
        </DeepLinkSectionContext.Provider>,
      );
      const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      expect(rendered).toContain(targetId);
    }
  });

  it('lands on the AsyncAPI message switcher and payload fields', () => {
    const messagesNode = {
      nodeType: nodeTypes.ITEM,
      variant: 'messages',
      messages: [
        {
          name: 'userSignedUp',
          label: 'userSignedUp',
          summary: 'A user signed up',
          schemaId: 'components/schemas/Tag',
        },
      ],
    } as unknown as ItemContentNode;

    const indexer = collected(
      new ApiDocsSearchIndexer({
        basePath: BASE_PATH,
        store: { schemaStore: SCHEMA_STORE },
        document: DOCUMENT,
      }),
    );
    indexer.addItem({
      type: 'link',
      label: 'User events',
      link: ITEM_ID,
      content: { contentType: contentType.ITEM, children: [messagesNode] },
    } as unknown as ApiItem);

    const [doc] = indexer.getResult();
    const params = (doc.parameters ?? []).filter((p) => p.deepLink);
    const message = params.find((p) => p.place === 'message');
    expect(message?.deepLink).toBe('/pet/updatepet#pet/updatepet/messages&m=usersignedup');

    for (const param of params) {
      const targetId = deepLinkToId(param.deepLink as string);
      const container = renderAtHash(`#${targetId}`, <MessagesSection node={messagesNode} />);
      const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      expect(rendered).toContain(targetId);
    }
  });

  it('lands on MCP tool schema fields and prompt arguments', () => {
    const mcp = {
      tools: [
        {
          name: 'echo',
          description: 'Echoes back the input',
          inputSchema: {
            type: 'object',
            properties: { message: { type: 'string', description: 'Message to echo' } },
            required: ['message'],
          },
          outputSchema: {
            type: 'object',
            properties: { echoed: { type: 'string', description: 'The echoed text' } },
          },
        },
      ],
      prompts: [
        {
          name: 'complex_prompt',
          description: 'A prompt with arguments',
          arguments: [{ name: 'temperature', description: 'Temperature setting', required: true }],
        },
      ],
    };
    const document = { ...DOCUMENT, 'x-mcp': mcp };
    const mcpItem = (httpVerb: string, name: string) =>
      ({
        type: 'link',
        label: name,
        link: ITEM_ID,
        httpVerb,
        content: {
          contentType: contentType.ITEM,
          meta: { name },
          children: [{ nodeType: nodeTypes.MARKDOC, content: [] }],
        },
      }) as unknown as ApiItem;

    const indexer = collected(
      new ApiDocsSearchIndexer({
        basePath: BASE_PATH,
        store: { schemaStore: SCHEMA_STORE },
        document: document,
      }),
    );
    indexer.addItem(mcpItem('tool', 'echo'));
    indexer.addItem(mcpItem('prompt', 'complex_prompt'));
    const [tool, prompt] = indexer.getResult();

    expect((tool.parameters ?? []).map((p) => p.name)).toEqual(['message', 'echoed']);
    for (const param of tool.parameters ?? []) {
      const targetId = deepLinkToId(param.deepLink as string);
      const container = renderAtHash(`#${targetId}`, <McpTool name="echo" />, { mcp });
      const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      expect(rendered).toContain(targetId);
    }

    expect((prompt.parameters ?? []).map((p) => p.name)).toEqual(['temperature']);
    for (const param of prompt.parameters ?? []) {
      const targetId = deepLinkToId(param.deepLink as string);
      const container = renderAtHash(`#${targetId}`, <McpPrompt name="complex_prompt" />, { mcp });
      const rendered = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      expect(rendered).toContain(targetId);
    }
  });

  it('lands on Kafka message-binding key fields', () => {
    const container = {
      nodeType: nodeTypes.CONTAINER,
      panels: [
        {
          title: 'Message configuration',
          children: [
            {
              kind: panelKind.MESSAGE_BINDING,
              bindingsByMessageKey: {
                userSignedUp: {
                  bindingKey: 'kafka',
                  bindingValue: {},
                  keySchemaId: 'components/schemas/Tag',
                },
              },
            },
          ],
        },
      ],
      children: [],
    } as unknown as ContainerNode;

    const indexer = collected(
      new ApiDocsSearchIndexer({
        basePath: BASE_PATH,
        store: { schemaStore: SCHEMA_STORE },
        document: DOCUMENT,
      }),
    );
    indexer.addItem({
      type: 'link',
      label: 'User events',
      link: ITEM_ID,
      content: { contentType: contentType.ITEM, children: [container] },
    } as unknown as ApiItem);

    const [doc] = indexer.getResult();
    const params = (doc.parameters ?? []).filter((p) => p.place === 'message bindings');
    expect(params.length).toBeGreaterThan(0);
    expect(params[0].deepLink).toBe(
      '/pet/updatepet#pet/updatepet/messages&m=usersignedup&t=bindings&path=name',
    );

    for (const param of params) {
      const targetId = deepLinkToId(param.deepLink as string);
      const rendered = renderAtHash(
        `#${targetId}`,
        <DeepLinkSectionContext.Provider
          value={{ asyncSection: 'messages', messageKey: 'userSignedUp', t: 'bindings' }}
        >
          <SchemaView schemaId="components/schemas/Tag" expandByDefault level={1} />
        </DeepLinkSectionContext.Provider>,
      );
      const ids = Array.from(rendered.querySelectorAll('[id]')).map((el) => el.id);
      expect(ids).toContain(targetId);
    }
  });

  it('keeps the discriminated field path the renderer builds', () => {
    const deepLinks = indexRequestBodyFields().map((field) => field.deepLink);
    const link = (suffix: string): string => `/pet/updatepet#pet/updatepet/t=request&${suffix}`;

    expect(deepLinks).toContain(link('path=&d=0/photourls'));
    expect(deepLinks).toContain(link('path=&d=0/huntingskill'));
    expect(deepLinks).toContain(link('path=&d=1/packsize'));
    expect(deepLinks).toContain(link('path=&d=0/origin&oneof=0/sheltername'));
    expect(deepLinks).toContain(link('path=&d=0/origin&oneof=1/kennels'));
    expect(deepLinks).toContain(link('path=&d=0/tags[]/name'));
    expect(deepLinks).toContain(link('path=&d=0/origin&oneof=1/kennels[]/code'));
    expect(deepLinks).toContain(link('path=pettype'));
  });

  it('links the fields of options that inherit the discriminator host with a oneOf', () => {
    const own = (name: string) => ({ type: 'object', properties: { [name]: { type: 'string' } } });
    const schemas = {
      Channel: {
        type: 'object',
        properties: { type: { type: 'string' } },
        oneOf: [ref('Sms'), ref('Mail')],
        discriminator: discriminator('type', { sms: 'Sms', mail: 'Mail' }),
      },
      Sms: { allOf: [ref('Channel'), own('phone')] },
      Mail: { allOf: [ref('Channel'), own('address')] },
    };
    const fields = indexBodyFields(schemas, 'Channel');

    expect(fields.map(({ deepLink }) => deepLink)).toEqual(
      expect.arrayContaining([requestLink('path=&d=0/phone'), requestLink('path=&d=1/address')]),
    );
    expect(unrenderedFieldIds(fields, schemas, 'Channel')).toEqual([]);
  });

  it('keeps the field path of a discriminator option that is a discriminator host', () => {
    const schemas = {
      Drink: {
        oneOf: [ref('Brew'), ref('Juice')],
        discriminator: discriminator('kind', { brew: 'Brew', juice: 'Juice' }),
      },
      Brew: {
        properties: { temperature: { type: 'string' } },
        oneOf: [ref('Espresso'), ref('Latte')],
        discriminator: discriminator('style', { espresso: 'Espresso', latte: 'Latte' }),
      },
      Espresso: {
        type: 'object',
        properties: {
          kind: { type: 'string' },
          style: { type: 'string' },
          shots: { type: 'integer' },
        },
      },
      Latte: {
        type: 'object',
        properties: {
          kind: { type: 'string' },
          style: { type: 'string' },
          milk: { type: 'string' },
        },
      },
      Juice: {
        type: 'object',
        properties: { kind: { type: 'string' }, fruit: { type: 'string' } },
      },
    };
    const deepLinks = indexBodyFields(schemas, 'Drink').map((field) => field.deepLink);

    expect(deepLinks).toContain(requestLink('path=kind'));
    expect(deepLinks).toContain(requestLink('path=&d=0/style'));
    expect(deepLinks).toContain(requestLink('path=&d=0&d=0/shots'));
    expect(deepLinks).toContain(requestLink('path=&d=0&d=1/milk'));
    expect(deepLinks).toContain(requestLink('path=&d=1/fruit'));
    expect(deepLinks).toContain(requestLink('path=&d=0/temperature'));
  });

  it.each(['3.0.3', '3.1.0'])(
    'leaves out a request field with readOnly next to its $ref in OpenAPI %s',
    (openapi) => {
      const schemas = {
        Pet: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            source: { readOnly: true, $ref: '#/components/schemas/Source' },
          },
        },
        Source: { type: 'object', properties: { medium: { type: 'string' } } },
      };
      const fields = indexRequestBodyFields(
        storeOf(schemas),
        { ...DOCUMENT, openapi, components: { schemas } },
        'components/schemas/Pet',
      );

      expect(fields.map(({ name }) => name)).toEqual(['id']);
    },
  );

  describe('when an option inherits a schema that the walk entered before', () => {
    const own = (name: string) => ({ type: 'object', properties: { [name]: { type: 'string' } } });
    const options = {
      Home: own('street'),
      Farm: own('acres'),
      Toy: own('squeak'),
      Ball: own('bounce'),
      Dog: own('packSize'),
    };
    const homeOrFarm = { oneOf: [ref('Home'), ref('Farm')] };
    const toyOrBall = { oneOf: [ref('Toy'), ref('Ball')] };

    it.each([
      [
        'another option',
        {
          Pet: { oneOf: [ref('Cat'), ref('Kitten')] },
          Cat: { ...own('id'), ...homeOrFarm },
          Kitten: { allOf: [ref('Cat'), own('size'), toyOrBall] },
        },
        ['&oneof=1&oneof=0&oneof=0/size', '&oneof=1&oneof=0&oneof=1/bounce'],
      ],
      [
        'a part of the host',
        {
          Pet: { allOf: [ref('Animal'), { oneOf: [ref('Cat'), ref('Dog')] }] },
          Animal: { ...own('id'), ...homeOrFarm },
          Cat: { allOf: [ref('Animal'), own('size')] },
        },
        ['&oneof=0&oneof=0&oneof=0/size', '&oneof=0&oneof=1/packsize'],
      ],
      [
        'a part of the host, before another group',
        {
          Pet: { allOf: [ref('Animal'), { oneOf: [ref('Cat'), ref('Dog')] }, toyOrBall] },
          Animal: { ...own('id'), ...homeOrFarm },
          Cat: { allOf: [ref('Animal'), own('size')] },
        },
        ['&oneof=0&oneof=0&oneof=1&oneof=1/bounce'],
      ],
      [
        'the schema that lists the option',
        {
          Pet: { allOf: [ref('Animal'), toyOrBall] },
          Animal: { ...own('id'), oneOf: [ref('Cat'), ref('Dog')] },
          Cat: { allOf: [ref('Animal'), own('size')] },
        },
        ['&oneof=0&oneof=0/size', '&oneof=0&oneof=1/bounce'],
      ],
      [
        'an option of the group before',
        {
          Pet: {
            allOf: [{ oneOf: [ref('Cat'), ref('Dog')] }, { oneOf: [ref('Kitten'), ref('Dog')] }],
          },
          Cat: { ...own('id'), ...homeOrFarm },
          Kitten: { allOf: [ref('Cat'), own('size')] },
        },
        ['&oneof=0&oneof=0&oneof=0&oneof=0/size', '&oneof=0&oneof=1&oneof=0&oneof=0/acres'],
      ],
    ])('links the fields of %s', (_name, pets, paths) => {
      const schemas: Record<string, Record<string, unknown>> = { ...options, ...pets };
      const fields = indexBodyFields(schemas, 'Pet');

      expect(unrenderedFieldIds(fields, schemas, 'Pet')).toEqual([]);
      expect(fields.map(({ deepLink }) => deepLink)).toEqual(
        expect.arrayContaining(paths.map((path) => requestLink(`path=${path}`))),
      );
    });
  });

  it.each([
    [
      'two oneOf groups in one allOf',
      {
        allOf: [
          ref('Base'),
          { oneOf: [ref('Cat'), ref('Dog')] },
          { oneOf: [ref('Pup'), ref('Old')] },
        ],
      },
      ['&oneof=0&oneof=0/id', '&oneof=1&oneof=0/packsize', '&oneof=0&oneof=1/age'],
    ],
    [
      'a oneOf group that an allOf part brings through its own allOf',
      { allOf: [ref('Mixed'), { oneOf: [ref('Pup'), ref('Old')] }] },
      ['&oneof=0&oneof=0/id', '&oneof=1&oneof=0/packsize', '&oneof=0&oneof=1/age'],
    ],
    [
      'a oneOf group before an anyOf group',
      {
        allOf: [
          ref('Base'),
          { oneOf: [ref('Pup'), ref('Old')] },
          { anyOf: [ref('Cat'), ref('Dog')] },
        ],
      },
      ['&oneof=0&oneof=0/id', '&oneof=1&oneof=0/packsize', '&oneof=0&oneof=1/age'],
    ],
    [
      'anyOf and oneOf side by side',
      {
        properties: { id: { type: 'string' } },
        oneOf: [ref('Pup'), ref('Old')],
        anyOf: [ref('Cat'), ref('Dog')],
      },
      ['&oneof=0&oneof=0/id', '&oneof=1&oneof=0/packsize', '&oneof=0&oneof=1/age'],
    ],
  ])('lands on the fields of %s', (_name, root, paths) => {
    const object = (...names: string[]) => ({
      type: 'object',
      properties: Object.fromEntries(names.map((name) => [name, { type: 'string' }])),
    });
    const schemas = {
      Pet: root,
      Base: object('id'),
      Mixed: { allOf: [ref('Base'), { oneOf: [ref('Cat'), ref('Dog')] }] },
      Cat: { allOf: [object('huntingSkill')] },
      Dog: object('packSize'),
      Pup: object('litter'),
      Old: object('age'),
    };
    const fields = indexBodyFields(schemas, 'Pet');

    expect(fields.map(({ name }) => name).sort()).toEqual([
      'age',
      'huntingSkill',
      'id',
      'litter',
      'packSize',
    ]);
    expect(fields.map(({ deepLink }) => deepLink)).toEqual(
      expect.arrayContaining(paths.map((path) => requestLink(`path=${path}`))),
    );
    expect(unrenderedFieldIds(fields, schemas, 'Pet')).toEqual([]);

    const holder = { ...schemas, Owner: { type: 'object', properties: { pet: ref('Pet') } } };
    const nestedFields = indexBodyFields(holder, 'Owner');

    expect(nestedFields).toHaveLength(fields.length + 1);
    expect(unrenderedFieldIds(nestedFields, holder, 'Owner')).toEqual([]);
  });

  describe('beside another variant group', () => {
    const object = (...names: string[]) => ({
      type: 'object',
      properties: Object.fromEntries(names.map((name) => [name, { type: 'string' }])),
    });
    const kind = { propertyName: 'kind' };
    const mapping = { cat: ref('Cat').$ref, dog: ref('Dog').$ref };
    const pets = { oneOf: [ref('Cat'), ref('Dog')] };
    const ages = { oneOf: [ref('Pup'), ref('Old')] };
    const base = {
      Base: object('id'),
      Cat: object('kind', 'huntingSkill'),
      Dog: object('kind', 'packSize'),
      Pup: object('litter'),
      Old: object('age'),
      Home: object('street'),
      Farm: object('barn'),
    };
    const places = { oneOf: [ref('Home'), ref('Farm')] };

    it.each([
      ['a first option with its own group', { Cat: { ...base.Cat, ...places } }, [pets, ages]],
      ['a later option with its own group', { Dog: { ...base.Dog, ...places } }, [pets, ages]],
      [
        'an option of the last group with its own group',
        { Old: { ...base.Old, ...places } },
        [pets, ages],
      ],
      [
        'an anyOf option with its own oneOf before another group',
        { Cat: { ...base.Cat, ...places } },
        [{ anyOf: pets.oneOf }, ages],
      ],
      [
        'an option that gets its own group from an allOf part',
        { Cat: { allOf: [base.Cat, places] } },
        [pets, ages],
      ],
    ])('links %s to the rendered fields', (_name, changed, groups) => {
      const schemas = { ...base, ...changed, Pet: { allOf: [ref('Base'), ...groups] } };
      const fields = indexBodyFields(schemas, 'Pet');

      expect(new Set(fields.map(({ name }) => name))).toEqual(
        new Set(['id', 'kind', 'huntingSkill', 'packSize', 'litter', 'age', 'street', 'barn']),
      );
      expect(unrenderedFieldIds(fields, schemas, 'Pet')).toEqual([]);
    });

    it.each([
      ['next to the group', { ...base.Base, ...pets }],
      ['in another allOf part', { allOf: [ref('Base'), pets] }],
    ])('links the host fields %s when the first option has its own group', (_name, Pet) => {
      const schemas = { ...base, Cat: { ...base.Cat, ...places }, Pet };
      const fields = indexBodyFields(schemas, 'Pet');

      expect(fields.map(({ name }) => name)).toContain('id');
      expect(unrenderedFieldIds(fields, schemas, 'Pet')).toEqual([]);
    });

    it('links the host fields when the first option is a discriminator host', () => {
      const schemas = {
        ...base,
        Animal: { oneOf: [ref('Cat'), ref('Dog')], discriminator: { ...kind, mapping } },
        Pet: { ...base.Base, oneOf: [ref('Animal'), ref('Pup')] },
      };
      const fields = indexBodyFields(schemas, 'Pet');

      expect(fields.map(({ name }) => name)).toContain('id');
      expect(unrenderedFieldIds(fields, schemas, 'Pet')).toEqual([]);
    });

    const chain = (depth: number) => ({
      ...base,
      ...Object.fromEntries(
        Array.from({ length: depth }, (_, level) => [
          `Level${level}`,
          {
            allOf: [
              object(`field${level}`),
              { oneOf: [ref(`Level${level + 1}`), ref('Pup')] },
              { oneOf: [ref(`Level${level + 1}`), ref('Old')] },
            ],
          },
        ]),
      ),
      [`Level${depth}`]: object('leaf'),
    });

    it.each([2, 3])(
      'links a chain of %i levels whose groups repeat the same first option',
      (depth) => {
        const schemas = chain(depth);
        const fields = indexBodyFields(schemas, 'Level0');

        expect(fields.map(({ name }) => name)).toContain('field0');
        expect(unrenderedFieldIds(fields, schemas, 'Level0')).toEqual([]);
      },
    );

    it('keeps the links of a deep chain short', () => {
      const fields = indexBodyFields(chain(20), 'Level0');

      expect(fields.map(({ name }) => name)).toContain('field0');
      expect(Math.max(...fields.map(({ deepLink }) => deepLink.length))).toBeLessThan(2_000);
    });

    it.each([
      ['next to its own group', { ...base.Base, oneOf: [ref('Node'), ref('Pup')] }, ['litter']],
      [
        'beside another group',
        { allOf: [ref('Base'), { oneOf: [ref('Node'), ref('Pup')] }, ages] },
        ['litter', 'age'],
      ],
      [
        'beside an inline group',
        {
          allOf: [
            ref('Base'),
            { oneOf: [ref('Node'), ref('Pup')] },
            { oneOf: [object('x'), object('y')] },
          ],
        },
        ['litter', 'x', 'y'],
      ],
    ])(
      'links the fields of a schema that is an option of its own group %s',
      (_name, Node, names) => {
        const schemas = { ...base, Node };
        const fields = indexBodyFields(schemas, 'Node');

        expect(fields.map(({ name }) => name)).toEqual(expect.arrayContaining(['id', ...names]));
        expect(unrenderedFieldIds(fields, schemas, 'Node')).toEqual([]);
      },
    );

    it('indexes an option whose allOf parts share their bases', () => {
      const depth = 10;
      const parts = ['A', 'B', 'C', 'D'];
      const levels = Object.fromEntries(
        Array.from({ length: depth }, (_, level) =>
          parts.map((part) => [
            `${part}${level}`,
            {
              allOf: [
                object(`${part}${level}`),
                ...parts.map((next) => ref(`${next}${level + 1}`)),
              ],
            },
          ]),
        ).flat(),
      );
      const leaves = Object.fromEntries(parts.map((part) => [`${part}${depth}`, object('leaf')]));
      const schemas = {
        ...base,
        ...levels,
        ...leaves,
        Pet: { allOf: [ref('Base'), { oneOf: [ref('A0'), ref('Pup')] }, ages] },
      };

      expect(indexBodyFields(schemas, 'Pet').map(({ name }) => name)).toContain('id');
    }, 1_000);

    it.each([
      ['without a mapping, first', [{ ...pets, discriminator: kind }, ages]],
      ['without a mapping, last', [ages, { ...pets, discriminator: kind }]],
      ['with a mapping, first', [{ ...pets, discriminator: { ...kind, mapping } }, ages]],
      ['with a mapping, last', [ages, { ...pets, discriminator: { ...kind, mapping } }]],
    ])('links only rendered fields for a discriminator group %s', (_name, groups) => {
      const schemas = { ...base, Pet: { allOf: [ref('Base'), ...groups] } };
      const fields = indexBodyFields(schemas, 'Pet');

      expect(fields).not.toHaveLength(0);
      expect(unrenderedFieldIds(fields, schemas, 'Pet')).toEqual([]);
    });
  });

  it('indexes the other options when a group has an empty entry', () => {
    const object = (name: string) => ({ type: 'object', properties: { [name]: {} } });
    const fields = indexBodyFields(
      {
        Pet: { allOf: [{ oneOf: [null, ref('Dog')] }, { oneOf: [ref('Pup')] }] },
        Dog: object('packSize'),
        Pup: object('litter'),
      },
      'Pet',
    );

    expect(fields.map(({ name }) => name).sort()).toEqual(['litter', 'packSize']);
  });

  it('keeps the outer discriminator row for a nested host on the same property', () => {
    const schemas = {
      Drink: {
        oneOf: [ref('Brew'), ref('Juice')],
        discriminator: discriminator('kind', { brew: 'Brew', juice: 'Juice' }),
      },
      Brew: {
        oneOf: [ref('Espresso'), ref('Latte')],
        discriminator: discriminator('kind', { espresso: 'Espresso', latte: 'Latte' }),
      },
      Espresso: {
        type: 'object',
        properties: { kind: { type: 'string' }, shots: { type: 'integer' } },
      },
      Latte: {
        type: 'object',
        properties: { kind: { type: 'string' }, milk: { type: 'string' } },
      },
      Juice: {
        type: 'object',
        properties: { kind: { type: 'string' }, fruit: { type: 'string' } },
      },
    };
    const fields = indexBodyFields(schemas, 'Drink');

    expect(fields).toEqual([
      { name: 'kind', deepLink: requestLink('path=kind') },
      { name: 'shots', deepLink: requestLink('path=&d=0&d=0/shots') },
      { name: 'milk', deepLink: requestLink('path=&d=0&d=1/milk') },
      { name: 'fruit', deepLink: requestLink('path=&d=1/fruit') },
    ]);
    expect(unrenderedFieldIds(fields, schemas, 'Drink')).toEqual([]);
  });

  it('keeps every outer discriminator row in options three hosts deep', () => {
    const schemas = {
      Drink: {
        oneOf: [ref('Brew'), ref('Juice')],
        discriminator: discriminator('kind', { brew: 'Brew', juice: 'Juice' }),
      },
      Brew: {
        oneOf: [ref('Espresso'), ref('Tea')],
        discriminator: discriminator('style', { espresso: 'Espresso', tea: 'Tea' }),
      },
      Espresso: {
        oneOf: [ref('Single'), ref('Double')],
        discriminator: discriminator('size', { single: 'Single', double: 'Double' }),
      },
      Single: {
        type: 'object',
        properties: {
          kind: { type: 'string' },
          style: { type: 'string' },
          size: { type: 'string' },
          shots: { type: 'integer' },
        },
      },
      Double: {
        type: 'object',
        properties: {
          kind: { type: 'string' },
          style: { type: 'string' },
          size: { type: 'string' },
          crema: { type: 'string' },
        },
      },
      Tea: {
        type: 'object',
        properties: {
          kind: { type: 'string' },
          style: { type: 'string' },
          leaf: { type: 'string' },
        },
      },
      Juice: {
        type: 'object',
        properties: { kind: { type: 'string' }, fruit: { type: 'string' } },
      },
    };
    const fields = indexBodyFields(schemas, 'Drink');

    expect(fields).toEqual([
      { name: 'kind', deepLink: requestLink('path=kind') },
      { name: 'style', deepLink: requestLink('path=&d=0/style') },
      { name: 'size', deepLink: requestLink('path=&d=0&d=0/size') },
      { name: 'shots', deepLink: requestLink('path=&d=0&d=0&d=0/shots') },
      { name: 'crema', deepLink: requestLink('path=&d=0&d=0&d=1/crema') },
      { name: 'leaf', deepLink: requestLink('path=&d=0&d=1/leaf') },
      { name: 'fruit', deepLink: requestLink('path=&d=1/fruit') },
    ]);
    expect(unrenderedFieldIds(fields, schemas, 'Drink')).toEqual([]);
  });

  it('keeps sibling option paths when an option that inherits the discriminator declares a oneOf', () => {
    const schemas = {
      Pet: {
        type: 'object',
        properties: {
          petType: { type: 'string' },
          name: { type: 'string' },
          nickname: { type: 'string' },
        },
        discriminator: discriminator('petType', { cat: 'Cat', dog: 'Dog' }),
      },
      Cat: {
        allOf: [ref('Pet'), { oneOf: [{ required: ['name'] }, { required: ['nickname'] }] }],
      },
      Dog: {
        allOf: [ref('Pet'), { type: 'object', properties: { packSize: { type: 'integer' } } }],
      },
    };
    const fields = indexBodyFields(schemas, 'Pet');

    expect(fields).toEqual([
      { name: 'petType', deepLink: requestLink('path=pettype') },
      { name: 'name', deepLink: requestLink('path=&d=0/name') },
      { name: 'nickname', deepLink: requestLink('path=&d=0/nickname') },
      { name: 'packSize', deepLink: requestLink('path=&d=1/packsize') },
    ]);
    expect(unrenderedFieldIds(fields, schemas, 'Pet')).toEqual([]);
  });

  it('walks an option that redeclares a discriminator without variants as a plain option', () => {
    const schemas = {
      Pet: {
        oneOf: [ref('Cat'), ref('Dog')],
        discriminator: discriminator('petType', { cat: 'Cat', dog: 'Dog' }),
      },
      Cat: {
        type: 'object',
        properties: { petType: { type: 'string' }, breed: { type: 'string' } },
        discriminator: discriminator('breed', { lion: 'Lion' }),
      },
      Lion: {
        allOf: [ref('Cat'), { type: 'object', properties: { mane: { type: 'string' } } }],
      },
      Dog: {
        type: 'object',
        properties: { petType: { type: 'string' }, bark: { type: 'string' } },
      },
    };
    const fields = indexBodyFields(schemas, 'Pet');

    expect(fields).toEqual([
      { name: 'petType', deepLink: requestLink('path=pettype') },
      { name: 'breed', deepLink: requestLink('path=&d=0/breed') },
      { name: 'bark', deepLink: requestLink('path=&d=1/bark') },
    ]);
    expect(unrenderedFieldIds(fields, schemas, 'Pet')).toEqual([]);
  });

  it('keeps nested host paths below a schema that inherits the discriminator', () => {
    const schemas = {
      Cat: {
        allOf: [ref('Pet'), { type: 'object', properties: { huntingSkill: { type: 'string' } } }],
      },
      Pet: {
        type: 'object',
        properties: { petType: { type: 'string' }, name: { type: 'string' } },
        discriminator: discriminator('petType', { cat: 'Cat', dog: 'Dog' }),
      },
      Dog: {
        oneOf: [ref('Puppy'), ref('Adult')],
        discriminator: discriminator('age', { puppy: 'Puppy', adult: 'Adult' }),
      },
      Puppy: {
        type: 'object',
        properties: {
          petType: { type: 'string' },
          age: { type: 'string' },
          teeth: { type: 'integer' },
        },
      },
      Adult: {
        type: 'object',
        properties: {
          petType: { type: 'string' },
          age: { type: 'string' },
          packSize: { type: 'integer' },
        },
      },
    };
    const fields = indexBodyFields(schemas, 'Cat');

    expect(fields).toEqual([
      { name: 'petType', deepLink: requestLink('path=pettype') },
      { name: 'name', deepLink: requestLink('path=&d=0/name') },
      { name: 'huntingSkill', deepLink: requestLink('path=&d=0/huntingskill') },
      { name: 'age', deepLink: requestLink('path=&d=1/age') },
      { name: 'teeth', deepLink: requestLink('path=&d=1&d=0/teeth') },
      { name: 'packSize', deepLink: requestLink('path=&d=1&d=1/packsize') },
    ]);
    expect(unrenderedFieldIds(fields, schemas, 'Cat')).toEqual([]);
  });

  it('indexes only its own fields under its own option when the discriminator has more than 16 subtypes', () => {
    const extraSubtypes = Object.fromEntries(
      Array.from({ length: 15 }, (_, index) => [
        `Bird${index}`,
        { allOf: [ref('Pet'), { type: 'object', properties: { wingspan: { type: 'number' } } }] },
      ]),
    );
    const schemas = {
      Pet: {
        type: 'object',
        properties: { petType: { type: 'string' }, name: { type: 'string' } },
        discriminator: discriminator('petType', {
          cat: 'Cat',
          dog: 'Dog',
          ...Object.fromEntries(
            Object.keys(extraSubtypes).map((name) => [name.toLowerCase(), name]),
          ),
        }),
      },
      Cat: {
        allOf: [ref('Pet'), { type: 'object', properties: { huntingSkill: { type: 'string' } } }],
      },
      Dog: {
        allOf: [ref('Pet'), { type: 'object', properties: { packSize: { type: 'integer' } } }],
      },
      ...extraSubtypes,
    };
    const fields = indexBodyFields(schemas, 'Dog');

    expect(fields).toEqual([
      { name: 'petType', deepLink: requestLink('path=pettype') },
      { name: 'name', deepLink: requestLink('path=&d=1/name') },
      { name: 'packSize', deepLink: requestLink('path=&d=1/packsize') },
    ]);
    expect(unrenderedFieldIds(fields, schemas, 'Dog')).toEqual([]);
  });

  it('walks an option whose own discriminator sits in an inline allOf part as a nested host', () => {
    const schemas = {
      Payment: {
        oneOf: [ref('Card'), ref('Bank')],
        discriminator: discriminator('kind', { card: 'Card', bank: 'Bank' }),
      },
      Common: { type: 'object', properties: { kind: { type: 'string' } } },
      Card: {
        allOf: [
          ref('Common'),
          {
            oneOf: [ref('Visa'), ref('Amex')],
            discriminator: discriminator('network', { visa: 'Visa', amex: 'Amex' }),
          },
        ],
      },
      Visa: {
        type: 'object',
        properties: { network: { type: 'string' }, cvv: { type: 'string' } },
      },
      Amex: {
        type: 'object',
        properties: { network: { type: 'string' }, cid: { type: 'string' } },
      },
      Bank: {
        type: 'object',
        properties: { kind: { type: 'string' }, iban: { type: 'string' } },
      },
    };
    const fields = indexBodyFields(schemas, 'Payment');

    expect(fields).toEqual([
      { name: 'kind', deepLink: requestLink('path=kind') },
      { name: 'network', deepLink: requestLink('path=&d=0/network') },
      { name: 'cvv', deepLink: requestLink('path=&d=0&d=0/cvv') },
      { name: 'cid', deepLink: requestLink('path=&d=0&d=1/cid') },
      { name: 'iban', deepLink: requestLink('path=&d=1/iban') },
    ]);
    expect(unrenderedFieldIds(fields, schemas, 'Payment')).toEqual([]);
  });

  it('does not walk an option that inherits the discriminator through an intermediate parent as a nested host', () => {
    const schemas = {
      Pet: {
        type: 'object',
        properties: { petType: { type: 'string' } },
        discriminator: discriminator('petType', { cat: 'Cat' }),
      },
      Feline: { allOf: [ref('Pet')] },
      Cat: {
        allOf: [
          ref('Feline'),
          {
            oneOf: [ref('Lion'), ref('Lynx')],
            discriminator: discriminator('breed', { lion: 'Lion', lynx: 'Lynx' }),
          },
        ],
      },
      Lion: { type: 'object', properties: { breed: { type: 'string' }, mane: { type: 'string' } } },
      Lynx: {
        type: 'object',
        properties: { breed: { type: 'string' }, tufts: { type: 'string' } },
      },
    };
    const deepLinks = indexBodyFields(schemas, 'Pet').map((field) => field.deepLink);

    expect(deepLinks.filter((link) => link.includes('&d=0&d='))).toEqual([]);
  });
});
