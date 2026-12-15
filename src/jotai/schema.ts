import { atom } from 'jotai';
import { atomFamily } from 'jotai-family';

import type { OpenAPISchema } from '../types/openapi.js';
import type { SchemaEntry } from '../types/store.js';

import { storeAtom } from './store.js';

export const schemaStoreAtom = atom<Record<string, SchemaEntry>>((get) => {
  return get(storeAtom).schemaStore ?? {};
});

export const schemaEntryAtom = atomFamily((schemaId: string) =>
  atom<SchemaEntry | undefined>((get) => get(schemaStoreAtom)[schemaId]),
);

/** The document that schema `$ref`s resolve in: one object per schema store, shared by every schema panel. */
export const schemaDocumentAtom = atom((get) => {
  const schemaStore = get(schemaStoreAtom);
  const schemas: Record<string, OpenAPISchema | boolean> = {};
  for (const key of Object.keys(schemaStore)) {
    const entry = schemaStore[key];
    schemas[key.split('/').pop() ?? key] = entry.booleanSchema ?? entry.data;
  }
  return { openapi: '3.0.0', components: { schemas } };
});
