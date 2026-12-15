const COMPONENT_PREFIX = 'components/schemas/';

/**
 * An OpenAPI document whose `components.schemas` reads `resolvedSchemas` on each lookup (an id
 * under `components/schemas/` by its name, any other id as it is), so a lazy store resolves only
 * the entries the sampler reaches.
 */
export function toSamplerSpec(
  resolvedSchemas: Record<string, unknown>,
  openapiVersion = '3.0.0',
): Record<string, unknown> {
  const idOf = (name: string | symbol): string | undefined => {
    if (typeof name !== 'string') return undefined;
    if (COMPONENT_PREFIX + name in resolvedSchemas) return COMPONENT_PREFIX + name;
    return !name.startsWith(COMPONENT_PREFIX) && name in resolvedSchemas ? name : undefined;
  };
  const schemas = new Proxy<Record<string, unknown>>(
    {},
    {
      get: (_, name) => {
        const id = idOf(name);
        return id === undefined ? undefined : resolvedSchemas[id];
      },
      has: (_, name) => idOf(name) !== undefined,
      ownKeys: () => [
        ...new Set(
          Object.keys(resolvedSchemas).map((id) =>
            id.startsWith(COMPONENT_PREFIX) ? id.slice(COMPONENT_PREFIX.length) : id,
          ),
        ),
      ],
      getOwnPropertyDescriptor: (_, name) => {
        const id = idOf(name);
        return id === undefined
          ? undefined
          : { value: resolvedSchemas[id], writable: true, enumerable: true, configurable: true };
      },
    },
  );
  return {
    openapi: openapiVersion,
    info: { title: '', version: '' },
    paths: {},
    components: { schemas },
  };
}
