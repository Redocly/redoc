import { Fragment, useState } from 'react';

import type { ReactElement } from 'react';
import type { OAuthFlowEntry } from '../../types/store.js';
import type { SecurityScheme } from './types.js';
import type { TFunction } from '../../hooks/useTranslate.js';

import { ChevronRightIcon } from '@redocly/theme/icons/ChevronRightIcon/ChevronRightIcon';

import { useSpecTranslate } from '../../hooks/useTranslate.js';
import { OAUTH2_FLOW_NAMES, RESOURCES, useTelemetry } from '../../telemetry/index.js';
import type { Oauth2Flow } from '../../telemetry/index.js';
import { normalizeScopes } from '../../utils/security-scope.js';
import { Markdown } from '../common/Markdown.js';
import {
  DeprecatedBadge,
  FlowDescription,
  FlowProperties,
  FlowTitle,
  FlowTitleWrapper,
  FlowTypeBody,
  FlowTypeName,
  FlowTypeSection,
  FlowTypeTag,
  FlowWrapper,
  OtherScopesChevron,
  OtherScopesList,
  OtherScopesToggle,
  PropertyLabel,
  PropertyRow,
  PropertyValue,
  SchemeLink,
  ScopesLabel,
  ScopesList,
  ScopesSection,
} from './styled.js';
import { Divider } from './Divider.js';
import { ScopeTagWithTooltip } from './ScopeTagWithTooltip.js';

const MAX_VISIBLE_SCOPE_CHARS = 24;
const TYPES_WITHOUT_GENERIC_ROW: ReadonlySet<string> = new Set([
  'http',
  'apiKey',
  'httpApiKey',
  'oauth2',
  'openIdConnect',
  'mutualTLS',
]);

type SchemeDetailsProps = {
  scheme: SecurityScheme;
  scopeAlternatives: string[][];
  translate: TFunction;
};

export function SecurityFlowDetail({
  scheme,
  scopeAlternatives = [normalizeScopes(scheme.scopes)],
  acceptedScopes = scopeAlternatives.flat(),
}: {
  scheme: SecurityScheme;
  scopeAlternatives?: string[][];
  acceptedScopes?: string[];
}): ReactElement | null {
  const translate = useSpecTranslate();
  const { type, name } = scheme;
  if (!type || !name) return null;

  const details = { scheme, scopeAlternatives, translate };

  return (
    <FlowWrapper>
      <FlowTitleWrapper>
        <FlowTitle>{name}</FlowTitle>
        {scheme.deprecated && (
          <DeprecatedBadge>{translate('badges.deprecated', 'deprecated')}</DeprecatedBadge>
        )}
      </FlowTitleWrapper>
      {scheme.description && (
        <FlowDescription>
          {typeof scheme.description === 'string' ? (
            scheme.description
          ) : (
            <Markdown source={scheme.description} />
          )}
        </FlowDescription>
      )}
      <FlowProperties>
        {type === 'http' && <HttpSchemeDetails {...details} />}
        {(type === 'apiKey' || type === 'httpApiKey') && <ApiKeySchemeDetails {...details} />}
        {type === 'oauth2' && <OAuth2SchemeDetails {...details} acceptedScopes={acceptedScopes} />}
        {type === 'openIdConnect' && <OpenIdSchemeDetails {...details} />}
        {!TYPES_WITHOUT_GENERIC_ROW.has(type) && (
          <>
            <SchemeRow label="Scheme type:" value={type} />
            <RequiredScopeAlternatives alternatives={scopeAlternatives} translate={translate} />
          </>
        )}
      </FlowProperties>
    </FlowWrapper>
  );
}

function HttpSchemeDetails({
  scheme,
  scopeAlternatives,
  translate,
}: SchemeDetailsProps): ReactElement {
  return (
    <>
      <SchemeRow
        label={translate('httpAuthorizationScheme', 'HTTP Authorization Scheme')}
        value={scheme.scheme}
      />
      <SchemeRow label={translate('bearerFormat', 'Bearer Format')} value={scheme.bearerFormat} />
      <RequiredScopeAlternatives alternatives={scopeAlternatives} translate={translate} />
    </>
  );
}

function ApiKeySchemeDetails({
  scheme,
  scopeAlternatives,
  translate,
}: SchemeDetailsProps): ReactElement {
  if (!scheme.paramName) {
    return (
      <>
        <SchemeRow label="Scheme type:" value={scheme.type} />
        <SchemeRow label="Location:" value={scheme.in} />
        <RequiredScopeAlternatives alternatives={scopeAlternatives} translate={translate} />
      </>
    );
  }
  const location = scheme.in ? `${scheme.in.charAt(0).toUpperCase() + scheme.in.slice(1)} ` : '';
  return (
    <>
      <SchemeRow
        label={`${location}${translate('parameterName', 'parameter name')}:`}
        value={<span translate="no">{scheme.paramName}</span>}
      />
      <RequiredScopeAlternatives alternatives={scopeAlternatives} translate={translate} />
    </>
  );
}

function OAuth2SchemeDetails({
  scheme,
  scopeAlternatives,
  acceptedScopes,
  translate,
}: SchemeDetailsProps & { acceptedScopes: string[] }): ReactElement {
  const flows = scheme.flows;
  if (!flows) return <></>;
  const scopeDescriptions = buildScopeDescriptionIndex(flows);

  const flowEntries = Object.entries(flows).filter(([, val]) => val != null) as [
    string,
    OAuthFlowEntry,
  ][];

  return (
    <>
      {scheme.oauth2MetadataUrl && (
        <SchemeRow
          label={`${translate('oauth2MetadataUrl', 'OAuth2 Metadata URL')}:`}
          value={
            <SchemeLink href={scheme.oauth2MetadataUrl} target="_blank" rel="noopener noreferrer">
              {scheme.oauth2MetadataUrl}
            </SchemeLink>
          }
        />
      )}
      <RequiredScopeAlternatives
        alternatives={scopeAlternatives}
        scopeDescriptions={scopeDescriptions}
        translate={translate}
      />
      {flowEntries.map(([flowType, flow]) => (
        <OAuthFlowSection
          key={flowType}
          flowType={flowType}
          flow={flow}
          requiredScopes={scopeAlternatives.flat()}
          acceptedScopes={acceptedScopes}
          translate={translate}
        />
      ))}
    </>
  );
}

function OAuthFlowSection({
  flowType,
  flow,
  requiredScopes,
  acceptedScopes,
  translate,
}: {
  flowType: string;
  flow: OAuthFlowEntry;
  requiredScopes: string[];
  acceptedScopes: string[];
  translate: TFunction;
}): ReactElement {
  const [showOtherScopes, setShowOtherScopes] = useState(false);
  const telemetry = useTelemetry();
  const { authorizationUrl, tokenUrl, refreshUrl, deviceAuthorizationUrl, scopes } = flow;
  const otherScopes = getOtherScopes(acceptedScopes, scopes);

  const handleOtherScopesToggle = (): void => {
    const expanded = !showOtherScopes;
    if (OAUTH2_FLOW_NAMES.has(flowType)) {
      telemetry.sendSecurityOptionalScopesExpandedMessage([
        {
          ...RESOURCES.securityOptionalScopesToggle,
          expanded,
          flow: flowType as Oauth2Flow,
          optionalScopesCount: otherScopes.length,
          requiredScopesCount: new Set(requiredScopes).size,
        },
      ]);
    }
    setShowOtherScopes(expanded);
  };

  return (
    <FlowTypeSection>
      <FlowTypeTag>
        <span>{translate('flowType', 'Flow type')}</span>
        <FlowTypeName>{flowType}</FlowTypeName>
      </FlowTypeTag>
      <FlowTypeBody>
        {authorizationUrl && (
          <SchemeRow
            label={`${translate('authorizationUrl', 'Authorization URL')}:`}
            value={<SchemeLink href={authorizationUrl}>{authorizationUrl}</SchemeLink>}
          />
        )}
        {deviceAuthorizationUrl && (
          <SchemeRow
            label={`${translate('deviceAuthorizationUrl', 'Device Authorization URL')}:`}
            value={<SchemeLink href={deviceAuthorizationUrl}>{deviceAuthorizationUrl}</SchemeLink>}
          />
        )}
        {tokenUrl && (
          <SchemeRow
            label={`${translate('tokenUrl', 'Token URL')}:`}
            value={<SchemeLink href={tokenUrl}>{tokenUrl}</SchemeLink>}
          />
        )}
        {refreshUrl && (
          <SchemeRow
            label={`${translate('refreshUrl', 'Refresh URL')}:`}
            value={<SchemeLink href={refreshUrl}>{refreshUrl}</SchemeLink>}
          />
        )}
        {otherScopes.length > 0 && (
          <ScopesSection>
            <OtherScopesToggle
              type="button"
              aria-expanded={showOtherScopes}
              onClick={handleOtherScopesToggle}
            >
              {showOtherScopes
                ? translate('hideOptionalScopes', 'Hide other scopes')
                : translate('showOptionalScopes', 'Show other scopes')}
              <OtherScopesChevron $isOpen={showOtherScopes}>
                <ChevronRightIcon
                  size="var(--font-size-base)"
                  color="var(--tree-content-color-default)"
                />
              </OtherScopesChevron>
            </OtherScopesToggle>
            <OtherScopesList $isOpen={showOtherScopes}>
              {otherScopes.map(([scope, description]) => (
                <SchemeRow
                  key={scope}
                  label={
                    <ScopeTagWithTooltip text={scope} maxChars={MAX_VISIBLE_SCOPE_CHARS} large />
                  }
                  value={description || ' '}
                />
              ))}
            </OtherScopesList>
          </ScopesSection>
        )}
      </FlowTypeBody>
    </FlowTypeSection>
  );
}

function OpenIdSchemeDetails({
  scheme,
  scopeAlternatives,
  translate,
}: SchemeDetailsProps): ReactElement {
  return (
    <>
      {scheme.openIdConnectUrl && (
        <SchemeRow
          label={translate('connectUrl', 'Connect URL')}
          value={
            <SchemeLink href={scheme.openIdConnectUrl} target="_blank" rel="noopener noreferrer">
              {scheme.openIdConnectUrl}
            </SchemeLink>
          }
        />
      )}
      <RequiredScopeAlternatives alternatives={scopeAlternatives} translate={translate} />
    </>
  );
}

function SchemeRow({
  label,
  value,
}: {
  label: string | ReactElement;
  value?: string | ReactElement;
}): ReactElement | null {
  if (!value) return null;
  return (
    <PropertyRow>
      <PropertyLabel>{label}</PropertyLabel>
      <PropertyValue>{value}</PropertyValue>
    </PropertyRow>
  );
}

function getOtherScopes(
  acceptedScopes: string[],
  flowScopes: Record<string, string> | undefined,
): [string, string][] {
  if (!flowScopes) {
    return [];
  }

  const acceptedScopeSet = new Set(acceptedScopes);

  return Object.entries(flowScopes).filter(([scope]) => !acceptedScopeSet.has(scope.trim()));
}

function RequiredScopeAlternatives({
  alternatives,
  scopeDescriptions,
  translate,
}: {
  alternatives: string[][];
  scopeDescriptions?: Map<string, string> | null;
  translate: TFunction;
}): ReactElement {
  const isAnyOneScope =
    alternatives.length > 1 && alternatives.every((scopes) => scopes.length === 1);
  const label = isAnyOneScope
    ? translate('requiredScopesAnyOf', 'Required scopes (any one of)')
    : translate('requiredScopes', 'Required scopes');
  const scopeLists = isAnyOneScope ? [normalizeScopes(alternatives.flat())] : alternatives;

  return (
    <>
      {scopeLists.map((scopes, index) => (
        <Fragment key={index}>
          {index > 0 && <Divider label="or" />}
          <RequiredScopesRow label={label} scopes={scopes} scopeDescriptions={scopeDescriptions} />
        </Fragment>
      ))}
    </>
  );
}

function RequiredScopesRow({
  label,
  scopes,
  scopeDescriptions,
}: {
  label: string;
  scopes: string[];
  scopeDescriptions?: Map<string, string> | null;
}): ReactElement | null {
  if (scopes.length === 0) return null;

  if (scopeDescriptions && scopeDescriptions.size > 0) {
    return (
      <>
        <SchemeRow label={label} value=" " />
        {scopes.map((scope) => (
          <SchemeRow
            key={scope}
            label={<ScopeTagWithTooltip text={scope} maxChars={MAX_VISIBLE_SCOPE_CHARS} large />}
            value={scopeDescriptions.get(scope) || ' '}
          />
        ))}
      </>
    );
  }

  return (
    <ScopesSection>
      <ScopesLabel>{label}</ScopesLabel>
      <ScopesList>
        {scopes.map((scope) => (
          <ScopeTagWithTooltip key={scope} text={scope} maxChars={MAX_VISIBLE_SCOPE_CHARS} large />
        ))}
      </ScopesList>
    </ScopesSection>
  );
}

function buildScopeDescriptionIndex(
  flows: SecurityScheme['flows'] | undefined,
): Map<string, string> | null {
  if (!flows) {
    return null;
  }

  const scopeDescriptions = new Map<string, string>();

  Object.values(flows).forEach((flow) => {
    if (!flow?.scopes) {
      return;
    }

    Object.entries(flow.scopes).forEach(([scope, description]) => {
      const normalizedScope = scope.trim();

      if (!normalizedScope || scopeDescriptions.has(normalizedScope)) {
        return;
      }

      scopeDescriptions.set(normalizedScope, description);
    });
  });

  return scopeDescriptions.size > 0 ? scopeDescriptions : null;
}
