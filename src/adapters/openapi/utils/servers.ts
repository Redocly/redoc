import type { OpenAPIServer } from '../../../types/openapi.js';
import type { ServerEntry } from '../../../services/code-samples/source.js';
import type { CodeSamplePanelItem } from '../../../types/content.js';

import { type RbacProp, rbacFrom } from '../../rbac.js';
import { pickOperationServers, serversWithUrl } from './operation.js';

type ServersHost = { servers?: unknown };

/**
 * Servers an operation offers, in display order: its own servers with a `url` when there is at
 * least one, else the document's. Always a new array; the inputs are not modified.
 */
export function resolveOperationServers(
  operationServers: readonly OpenAPIServer[] | undefined,
  document: ServersHost,
): OpenAPIServer[] {
  let servers: OpenAPIServer[] = pickOperationServers(
    operationServers,
    document.servers as OpenAPIServer[] | undefined,
  );
  return servers;
}

/** The document's servers with a `url`, in display order, as in {@link resolveOperationServers}. */
export function resolveDocumentServers(document: ServersHost): OpenAPIServer[] {
  let servers: OpenAPIServer[] = serversWithUrl(document.servers as OpenAPIServer[] | undefined);
  return servers;
}

/** Transport shape of one server: a string-only description, variables as `{ default, enum }` (omitted when there are none), the RBAC marker kept. */
export function toServerEntry(server: OpenAPIServer): ServerEntry & RbacProp {
  const variables = Object.entries(server.variables ?? {});
  const entry: ServerEntry & RbacProp = {
    url: server.url,
    ...(server.name !== undefined && { name: server.name }),
    ...(typeof server.description === 'string' && { description: server.description }),
    ...(variables.length > 0 && {
      variables: Object.fromEntries(
        variables.map(([name, variable]) => [
          name,
          {
            ...(variable.default !== undefined && { default: variable.default }),
            ...(variable.enum !== undefined && { enum: variable.enum }),
          },
        ]),
      ),
    }),
    ...rbacFrom(server),
  };
  return entry;
}

/** The server as the code-sample panel's server switcher reads it: {@link toServerEntry} with only the `default` of each variable. */
export function toPanelServer(
  server: OpenAPIServer,
): NonNullable<CodeSamplePanelItem['servers']>[number] {
  const { variables, ...entry } = toServerEntry(server);
  if (!variables) return entry;
  return Object.assign(entry, {
    variables: Object.fromEntries(
      Object.entries(variables).map(([name, variable]) => [name, { default: variable.default }]),
    ),
  });
}
