import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import 'jest-styled-components';

import { NameWrapper } from '../styled.js';

describe('NameWrapper', () => {
  it('turns off font ligatures in property names', () => {
    const { container } = render(<NameWrapper>suffix</NameWrapper>);
    expect(container.firstChild).toHaveStyleRule('font-variant-ligatures', 'none');
  });
});
