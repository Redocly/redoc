import { useAtomValue } from 'jotai';

import type { ReactElement } from 'react';
import type { SecurityNode } from '../../types/content.js';
import type { ContentNodeProps } from '../Mapper.js';

import { storeAtom } from '../../jotai/store.js';
import { resolveSecurityRequirements } from '../../utils/security-requirements.js';
import { SecurityButtonPanel } from './SecurityButtonPanel.js';

export function SecuritySection({ node }: ContentNodeProps): ReactElement {
  const { securitySchemeStore } = useAtomValue(storeAtom);
  const requirements = resolveSecurityRequirements(node as SecurityNode, securitySchemeStore);

  if (requirements.length === 0) {
    return <></>;
  }

  return <SecurityButtonPanel requirements={requirements} />;
}
