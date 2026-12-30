// The open-source build attaches no access scopes, so every reader is a no-op.

export type RbacScope = Record<string, string>;

export function readRbacScope(_source: unknown): RbacScope | undefined {
  return undefined;
}

export function hasRbacScope(_source: unknown): boolean {
  return false;
}

export type RbacProp = Record<never, never>;

export function rbacProp(_scope: RbacScope | undefined): RbacProp {
  return {};
}

export function rbacFrom(_source: unknown): RbacProp {
  return {};
}

export function isRbacKey(_key: string): boolean {
  return false;
}

export function nestedRbacScope(
  outer: RbacScope | undefined,
  inner: RbacScope | undefined,
): RbacScope | undefined {
  return outer ?? inner;
}

export function admitsEveryReaderOf(
  _marker: RbacScope | undefined,
  _scope: RbacScope | undefined,
): boolean {
  return true;
}

export function operationRbacScope(
  _operation: object,
  _inherited?: RbacScope,
): RbacScope | undefined {
  return undefined;
}

export function splitRbacSection<T>(map: Record<string, T> | undefined): {
  sectionRbac: RbacScope | undefined;
  entries: [string, T][];
} {
  return { sectionRbac: undefined, entries: map ? Object.entries(map) : [] };
}

export function refPathRbacScope(
  _document: Record<string, unknown>,
  _value: unknown,
): RbacScope | undefined {
  return undefined;
}
