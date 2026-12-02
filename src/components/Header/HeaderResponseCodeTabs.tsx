import { memo } from 'react';

import type { ReactElement } from 'react';

import { ResponseCodeTabs } from '../common/ResponseCodeTabs.js';
import { useActiveResponseCode, useSelectResponseCode } from '../ItemContent/hooks.js';

type HeaderResponseCodeTabsProps = {
  codes: string[];
  itemId: string;
};

export const HeaderResponseCodeTabs = memo(function HeaderResponseCodeTabs({
  codes,
  itemId,
}: HeaderResponseCodeTabsProps): ReactElement {
  const activeCode = useActiveResponseCode(itemId, codes);
  const selectCode = useSelectResponseCode(itemId, codes.length);

  return (
    <ResponseCodeTabs
      codes={codes}
      activeCode={activeCode}
      onSelect={selectCode}
      data-response-codes-tablist
    />
  );
});
