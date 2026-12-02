import { styled } from 'styled-components';
import { useState } from 'react';

import type { PropsWithChildren, ReactElement } from 'react';

import { NestedToggleButton } from '../../common/NestedToggleButton.js';

type ServerVariablesToggleProps = {
  showText: string;
  hideText: string;
};

export function ServerVariablesToggle({
  showText,
  hideText,
  children,
}: PropsWithChildren<ServerVariablesToggleProps>): ReactElement {
  const [expanded, setExpanded] = useState(false);

  return (
    <Wrapper className="view-nested-wrapper">
      <ShowProperty
        expanded={expanded}
        label={expanded ? hideText : showText}
        onClick={() => setExpanded((prev) => !prev)}
      />
      {expanded && <StyledNested>{children}</StyledNested>}
    </Wrapper>
  );
}

const ShowProperty = styled(NestedToggleButton)`
  margin: var(--spacing-xxs) 0 var(--spacing-xs);
  width: 100%;
`;

const StyledNested = styled.div`
  padding-left: var(--schema-nested-offset);
  border-left: 1px solid var(--border-color-primary);
  margin: -10px 0 0 9px;
`;

const Wrapper = styled.div`
  width: 100%;
`;
