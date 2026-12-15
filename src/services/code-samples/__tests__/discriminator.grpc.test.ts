import { describe, expect, it } from 'vitest';

import { schemaDialect } from '../../../types/common.js';
import { applyActiveVariantsToSchema } from '../discriminator.js';

const oneofMembers = {
  card_token: { type: 'string', 'x-proto-oneof': 'payment' },
  cash: { type: 'boolean', 'x-proto-oneof': 'payment' },
};

describe('applyActiveVariantsToSchema with proto oneof members', () => {
  it('keeps one member of each oneof in a protobuf dialect entry', () => {
    const collapsed = applyActiveVariantsToSchema({
      schema: { type: 'object', properties: oneofMembers },
      schemaStore: {},
      activeOneOf: { 'oneof payment': 1 },
      dialect: schemaDialect.PROTOBUF,
    });

    expect(Object.keys(collapsed.properties as object)).toEqual(['cash']);
  });

  it('keeps every property of an entry without a dialect, even with proto tags', () => {
    const collapsed = applyActiveVariantsToSchema({
      schema: { type: 'object', 'x-proto-file': 'shop.proto', properties: oneofMembers },
      schemaStore: {},
    });

    expect(Object.keys(collapsed.properties as object)).toEqual(['card_token', 'cash']);
  });
});
