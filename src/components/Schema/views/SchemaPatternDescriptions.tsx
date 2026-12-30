import type { ReactElement } from 'react';
import type { PatternPart } from '../../../types/schema.js';

import { SchemaDescription } from '../SchemaDescription.js';
import { PatternValue } from '../styled.js';
import { DescriptionTableWrapper } from './SchemaEnumDescriptions.js';

export function SchemaPatternDescriptions({ patterns }: { patterns: PatternPart[] }): ReactElement {
  return (
    <DescriptionTableWrapper as="div">
      <table className="md">
        <thead>
          <tr>
            <th style={{ width: '50%' }}>Pattern</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          {patterns.map(({ pattern, description }, index) => (
            <tr key={index}>
              <td translate="no">
                <PatternValue>{pattern}</PatternValue>
              </td>
              <td>
                <SchemaDescription value={description} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </DescriptionTableWrapper>
  );
}
