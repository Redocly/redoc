import type { AsyncApiMessage } from '../../../types/asyncapi.js';
import type { ExampleEntry } from '../../../types/store.js';

import { encodeJsonPointerSegment } from '../../../utils/refPointer.js';
import { registerExample } from '../../helpers.js';
import { rbacProp, type RbacScope } from '../../rbac.js';

export function registerMessageExamples(
  exampleStore: Record<string, ExampleEntry>,
  message: AsyncApiMessage,
  messagePointer: string[],
  rbac?: RbacScope,
): string[] {
  if (!Array.isArray(message.examples)) return [];

  const ids: string[] = [];
  message.examples.forEach((example, index) => {
    if (example.payload === undefined && !example.headers) return;
    ids.push(
      registerExample(exampleStore, {
        id: [...messagePointer, 'examples', String(index)].map(encodeJsonPointerSegment).join('/'),
        value: example.payload,
        summary: example.summary || example.name,
        ...(example.headers ? { headers: example.headers } : {}),
        ...rbacProp(rbac),
      }),
    );
  });
  return ids;
}
