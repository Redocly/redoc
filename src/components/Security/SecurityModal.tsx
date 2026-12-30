import { Fragment, useState } from 'react';

import type { ReactElement } from 'react';
import type { SecurityRequirements, SecurityScheme } from './types.js';

import { Segmented } from '@redocly/theme/components/Segmented/Segmented';
import { SecurityIcon } from '@redocly/theme/icons/SecurityIcon/SecurityIcon';

import { SecurityFlowDetail } from './SecurityFlowDetail.js';
import { Divider } from './Divider.js';
import { Modal } from '../common/Modal.js';
import { useSpecTranslate } from '../../hooks/useTranslate.js';
import { acceptedScopes, isSameScheme } from '../../utils/security-requirements.js';
import { normalizeScopes } from '../../utils/security-scope.js';

type SecurityTab = {
  schemes: SecurityScheme[];
  scopeAlternatives?: string[][];
};

export function SecurityModal({
  requirements,
  onClose,
}: {
  requirements: SecurityRequirements;
  onClose: () => void;
}): ReactElement {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const translate = useSpecTranslate();

  const tabs = securityTabs(requirements);
  const activeTab = tabs[selectedIndex] || tabs[0];

  return (
    <Modal
      icon={<SecurityIcon size="24px" />}
      title={translate('security', 'Security')}
      onClose={onClose}
      tabs={
        tabs.length > 1 && (
          <Segmented
            value={selectedIndex}
            onChange={({ value }) => setSelectedIndex(value)}
            options={tabLabels(tabs).map((label, index) => ({
              label,
              value: index,
            }))}
          />
        )
      }
    >
      {activeTab.schemes.map((scheme, index) => (
        <Fragment key={scheme.name}>
          <SecurityFlowDetail
            scheme={scheme}
            scopeAlternatives={activeTab.scopeAlternatives}
            acceptedScopes={acceptedScopes(scheme, requirements)}
          />
          {index !== activeTab.schemes.length - 1 && <Divider label="and" />}
        </Fragment>
      ))}
    </Modal>
  );
}

function securityTabs(requirements: SecurityRequirements): SecurityTab[] {
  const tabs: SecurityTab[] = [];
  for (const { schemes } of requirements) {
    const scopes = schemes.length === 1 ? normalizeScopes(schemes[0].scopes) : [];
    if (scopes.length === 0) {
      tabs.push({ schemes });
      continue;
    }
    const sharedTab = tabs.find(
      (tab) => tab.scopeAlternatives && isSameScheme(tab.schemes[0], schemes[0]),
    );
    if (sharedTab) {
      sharedTab.scopeAlternatives?.push(scopes);
    } else {
      tabs.push({ schemes, scopeAlternatives: [scopes] });
    }
  }
  return tabs;
}

function tabLabels(tabs: SecurityTab[]): string[] {
  const names = tabs.map(({ schemes }) => schemes.map((scheme) => scheme.name).join(' and '));
  return names.map((name, index) => {
    if (names.indexOf(name) === names.lastIndexOf(name)) return name;
    const position = names.slice(0, index + 1).filter((other) => other === name).length;
    return `${name} (${position})`;
  });
}
