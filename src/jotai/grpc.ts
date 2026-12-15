import { atom } from 'jotai';

import type { GrpcTypeReference } from '../utils/grpc-reference-map.js';

import { buildGrpcReferenceMap } from '../utils/grpc-reference-map.js';
import { schemaStoreAtom } from './schema.js';
import {
  globalItemsAtom,
  routingBasePathAtom,
  schemaDefinitionSlugMapAtom,
  specTypeAtom,
} from './store.js';

export const grpcReferenceMapAtom = atom<Record<string, GrpcTypeReference[]>>((get) =>
  get(specTypeAtom) === 'grpc'
    ? buildGrpcReferenceMap(
        get(schemaStoreAtom),
        get(globalItemsAtom),
        get(schemaDefinitionSlugMapAtom),
        get(routingBasePathAtom),
      )
    : {},
);
