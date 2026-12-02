import { styled } from 'styled-components';

import type { KeyboardEvent, ReactElement } from 'react';

function responseCodeStatusDotColor(code: string): string {
  if (code.startsWith('2'))
    return 'var(--status-code-200-bg-color, var(--color-success-base, #00B200))';
  if (code.startsWith('3'))
    return 'var(--status-code-300-bg-color, var(--color-warning-base, #EB8700))';
  if (code.startsWith('4'))
    return 'var(--status-code-400-bg-color, var(--color-error-base, #E20C0C))';
  if (code.startsWith('5'))
    return 'var(--status-code-500-bg-color, var(--color-error-base, #E20C0C))';
  return 'var(--status-code-100-bg-color, var(--color-info-base, #6c757d))';
}

type ResponseCodeTabsProps = {
  codes: readonly string[];
  activeCode: string | undefined;
  onSelect: (code: string) => void;
  'aria-label'?: string;
  'data-response-codes-tablist'?: boolean;
};

/** A tablist with one tab per response code; arrow keys, Home and End select and focus a tab. */
export function ResponseCodeTabs({
  codes,
  activeCode,
  onSelect,
  'aria-label': ariaLabel = 'Response status',
  'data-response-codes-tablist': dataTablist,
}: ResponseCodeTabsProps): ReactElement {
  const focusableCode = activeCode && codes.includes(activeCode) ? activeCode : codes[0];

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const lastIndex = codes.length - 1;
    const indexByKey: Record<string, number> = {
      ArrowRight: index === lastIndex ? 0 : index + 1,
      ArrowLeft: index === 0 ? lastIndex : index - 1,
      Home: 0,
      End: lastIndex,
    };
    const nextIndex = indexByKey[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    onSelect(codes[nextIndex]);
    (event.currentTarget.parentElement?.children[nextIndex] as HTMLElement | undefined)?.focus();
  };

  return (
    <ResponseCodesTabList
      role="tablist"
      aria-label={ariaLabel}
      data-response-codes-tablist={dataTablist}
    >
      {codes.map((code, index) => (
        <ResponseCodeTab
          key={code}
          type="button"
          role="tab"
          aria-selected={code === activeCode}
          tabIndex={code === focusableCode ? 0 : -1}
          $active={code === activeCode}
          $code={code}
          onClick={() => onSelect(code)}
          onKeyDown={(event) => handleKeyDown(event, index)}
        >
          {code}
        </ResponseCodeTab>
      ))}
    </ResponseCodesTabList>
  );
}

const ResponseCodesTabList = styled.div`
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0;
  flex-wrap: wrap;
`;

const ResponseCodeTab = styled.button<{
  $active: boolean;
  $code: string;
}>`
  display: inline-flex;
  align-items: center;
  padding: 0 var(--spacing-sm);
  height: 24px;
  border-radius: var(--border-radius-md);
  border: none;
  cursor: pointer;
  font-family: var(--font-family-base);
  font-size: var(--font-size-base);
  font-weight: ${({ $active }) => ($active ? 'var(--font-weight-bold)' : 'var(--font-weight-regular)')};
  line-height: var(--line-height-base);
  color: ${({ $active }) =>
    $active ? 'var(--text-color-primary)' : 'var(--text-color-secondary)'};
  background-color: ${({ $active }) =>
    $active ? 'var(--tab-bg-color-filled, var(--border-color-secondary))' : 'transparent'};

  &::before {
    content: "";
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    margin-right: 4px;
    background-color: ${({ $code }) => responseCodeStatusDotColor($code)};
    border: 1px solid var(--bg-color, #fff);
  }

  &:hover {
    color: var(--text-color-primary);
  }
`;
