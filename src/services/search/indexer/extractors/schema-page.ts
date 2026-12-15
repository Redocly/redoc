import type { SchemaEntry } from '../../../../types/store.js';
import type { SchemaFieldUse } from '../schema-walker.js';
import type { ExtractContext } from './context.js';

import { schemaKind } from '../../../../types/common.js';
import { SCHEMA_FIELDS_PLACE } from '../places.js';
import { describe } from './context.js';

type SchemaPageFields = { use?: Omit<SchemaFieldUse, 'at'>; description: string };

export function extractSchemaPageFields(
  schemaName: string,
  schemaStore: Record<string, SchemaEntry> | undefined,
  ctx: ExtractContext,
): SchemaPageFields {
  const schemaId = `components/schemas/${schemaName}`;
  const entry = schemaStore?.[schemaId];
  if (!entry || entry.kind !== schemaKind.JSON_SCHEMA) return { description: '' };

  const use = ctx.walker.extractSchemaFields(
    { schemaId, place: SCHEMA_FIELDS_PLACE, link: ctx.link },
    { pathOnly: true },
  );
  const schema = ctx.walker.resolveEffectiveSchema(entry.data);
  return { use, description: describe(ctx, schema.description) };
}
