import { useMemo } from 'react';
import { styled } from 'styled-components';
import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { ItemContentNode, ParameterData } from '../../../types/content.js';
import type { DeepLinkSectionValue } from '../../../hooks/useDeepLinkSection.js';

import { SchemaView } from '../../Schema/SchemaView.js';
import { schemaEntryAtom } from '../../../jotai/schema.js';
import { DeepLinkSectionContext, useCallbackScope } from '../../../hooks/useDeepLinkSection.js';
import { formatParameterExample, isParameterLocation } from '../../../utils/serialize-parameter.js';

export function ParametersSection({ node }: { node: ItemContentNode }): ReactElement {
  const params = node.parameters;
  const paramLocation = node.variant as string;
  const callbackScope = useCallbackScope();

  const sectionData = useMemo<DeepLinkSectionValue>(
    () => ({ t: 'request', in: paramLocation, cb: callbackScope }),
    [paramLocation, callbackScope],
  );

  if (!params || params.length === 0) {
    return <></>;
  }

  return (
    <DeepLinkSectionContext.Provider value={sectionData}>
      <ParameterList>
        {params.map((param, index) => (
          <ParameterRow key={`${param.name}-${index}`} param={param} />
        ))}
      </ParameterList>
    </DeepLinkSectionContext.Provider>
  );
}

export function getParameterExampleSerializer(
  param: ParameterData,
): ((value: unknown) => string) | undefined {
  const location = param.in;
  if (!isParameterLocation(location)) return undefined;
  return (value) => formatParameterExample({ ...param, in: location }, value);
}

function ParameterRow({ param }: { param: ParameterData }): ReactElement {
  const schemaEntry = useAtomValue(schemaEntryAtom(param.schemaId));
  const paramSchema = schemaEntry?.data;
  const schema = useMemo(() => buildParameterSchema(param, paramSchema), [param, paramSchema]);
  const exampleSerializer = useMemo(() => getParameterExampleSerializer(param), [param]);
  const contentType = useMemo(
    () =>
      param.serializationMime
        ? { encoding: { [param.name]: { contentType: param.serializationMime } } }
        : undefined,
    [param],
  );

  return (
    <SchemaView
      schema={schema}
      level={1}
      exampleSerializer={exampleSerializer}
      bodyEncoding={contentType}
    />
  );
}

function buildParameterSchema(param: ParameterData, paramSchema: unknown): Record<string, unknown> {
  const paramHead = {
    ...(param.deprecated !== undefined ? { deprecated: param.deprecated } : {}),
    ...(param.description != null ? { description: param.description } : {}),
  };
  const paramExamples = {
    ...(param.example != null ? { example: param.example } : {}),
    ...(param.examples && Object.keys(param.examples).length > 0
      ? { examples: param.examples }
      : {}),
  };

  const propertyDef: Record<string, unknown> = {
    allOf: [paramHead, paramSchema, paramExamples],
    ...(param.badges?.length ? { 'x-badges': param.badges } : {}),
    ...param.extensions,
  };

  return {
    type: 'object',
    required: param.required ? [param.name] : [],
    properties: {
      [param.name]: propertyDef,
    },
  };
}

const ParameterList = styled.div`
  display: flex;
  flex-direction: column;
`;
