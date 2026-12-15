import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import 'jest-styled-components';

import { FieldNameBox } from '../styled.js';

describe('FieldNameBox', () => {
  it('turns off font ligatures in field names', () => {
    const { container } = render(<FieldNameBox>suffix</FieldNameBox>);
    expect(container.firstChild).toHaveStyleRule('font-variant-ligatures', 'none');
  });
});
