import protobuf from 'protobufjs';

import type { AnyNestedObject, IParserResult, Namespace, ReflectionObject, Root } from 'protobufjs';
import type { ProtoDefinition, ProtoFile, ProtoOptions } from '../../types/proto.js';

import { isRecord } from '../../utils/is-record.js';
import { reportError } from '../../telemetry/reportError.js';
import { bundledPathOf, getBundledFile } from './bundled.js';
import { dirname, joinPath } from './paths.js';
import { toProtoDefinition } from './to-definition.js';

export type ProtoReader = (path: string) => Promise<string | undefined>;

/** A non-weak import that no candidate path resolved; `file` is the importing file. */
export type MissingProtoImport = {
  importName: string;
  file: string;
  searched: string[];
  /** Names the import, the importing file and the paths searched. */
  message: string;
};

export type AmbiguousProtoImport = {
  importName: string;
  file: string;
  found: string[];
  message: string;
};

export type ParseProtoOptions = {
  entry: string;
  read: ProtoReader;
  importPaths?: string[];
  /** Receives each missing import; without it, a missing import is reported as an error. */
  onMissingImport?: (missing: MissingProtoImport) => void;
  onAmbiguousImport?: (ambiguous: AmbiguousProtoImport) => void;
};

export class ProtoParseError extends Error {
  readonly file?: string;

  constructor(message: string, file?: string) {
    super(message);
    this.name = 'ProtoParseError';
    this.file = file;
  }
}

type ParseWithFilename = typeof protobuf.parse & { filename: string | null };

const PARSE_OPTIONS = { keepCase: true, alternateCommentMode: true };

export async function parseProto({
  entry: entryPath,
  read,
  importPaths = [],
  onMissingImport = reportMissingImport,
  onAmbiguousImport,
}: ParseProtoOptions): Promise<ProtoDefinition> {
  const entry = joinPath('', entryPath) ?? entryPath;
  const source = await read(entry);

  if (source === undefined) {
    throw new ProtoParseError(`Cannot read "${entry}".`, entry);
  }

  const root = new protobuf.Root();
  const files: ProtoFile[] = [];
  const loaded = new Set<string>();
  const foundRoots: string[] = [];
  let importMissing = false;
  const takeFileOptions = createFileOptionsReader(root);

  const loadSource = async (path: string, importRoot: string, text: string): Promise<void> => {
    loaded.add(path);
    const parsed = parseFile(root, path, text);
    const imports = parsed.imports ?? [];
    const weakImports = parsed.weakImports ?? [];
    files.push({
      path,
      importRoot,
      package: parsed.package,
      ...detectSyntax(text),
      imports,
      weakImports: weakImports.length > 0 ? weakImports : undefined,
      options: takeFileOptions(parsed.package),
    });
    for (const name of imports) await loadImport(name, path, false);
    for (const name of weakImports) await loadImport(name, path, true);
  };

  const loadBundled = (path: string): void => {
    const file = getBundledFile(path);
    if (!file || loaded.has(path)) return;
    loaded.add(path);
    file.imports.forEach(loadBundled);
    addMissing(root, file.json.nested ?? {}, path);
    files.push({
      path,
      package: dirname(path).replaceAll('/', '.'),
      syntax: file.syntax ?? 'proto3',
      imports: file.imports,
      bundled: true,
      options: file.options,
    });
  };

  const loadImport = async (name: string, importer: string, weak: boolean): Promise<void> => {
    const bundledPath = bundledPathOf(name);
    if (bundledPath) {
      loadBundled(bundledPath);
      return;
    }
    const candidates = importCandidates(name, importer, importPaths);
    for (const [path, importRoot] of candidates) {
      if (loaded.has(path)) return;
      const text = await read(path);
      if (text !== undefined) {
        await loadSource(path, importRoot, text);
        return;
      }
    }

    const walked: string[] = [];
    const hits: Array<{ path: string; folder: string; text: string }> = [];
    for (const folder of parentFolders(dirname(importer))) {
      const path = joinPath(folder, name);
      if (path === undefined || candidates.has(path)) continue;
      walked.push(path);
      const text = await read(path);
      if (text !== undefined) hits.push({ path, folder, text });
    }
    const [nearest, ...further] = hits;
    if (nearest !== undefined) {
      foundRoots.push(nearest.folder);
      const others = further.filter((hit) => hit.text !== nearest.text).map((hit) => hit.path);
      if (others.length > 0) {
        onAmbiguousImport?.({
          importName: name,
          file: importer,
          found: [nearest.path, ...others],
          message: `Import "${name}" in "${importer}" matches ${others.length + 1} files; using ${nearest.path}.`,
        });
      }
      if (!loaded.has(nearest.path)) await loadSource(nearest.path, nearest.folder, nearest.text);
      return;
    }

    if (!weak) {
      importMissing = true;
      const searched = [...candidates.keys(), ...walked];
      const looked = searched.length > 0 ? ` (looked for ${searched.join(', ')})` : '';
      onMissingImport({
        importName: name,
        file: importer,
        searched,
        message: `Import "${name}" in "${importer}" was not found${looked}.`,
      });
    }
  };

  await loadSource(entry, importRootOf(entry, importPaths), source);
  const [entryFile] = files;
  if (entryFile.importRoot === '') entryFile.importRoot = importRootOf(entry, foundRoots);
  if (importMissing) {
    // Only resolveAll resolves the edition features that proto2 `required` and field presence read.
    root._resolveFeaturesRecursive('proto2');
    resolveWhatResolves(root);
  } else {
    resolveAll(root);
  }

  return toProtoDefinition(root, { entry, files, ...detectSyntax(source) });
}

function reportMissingImport({ file, message }: MissingProtoImport): void {
  reportError('invalidValue', new ProtoParseError(message, file));
}

function parseFile(root: Root, path: string, text: string): IParserResult {
  try {
    (protobuf.parse as ParseWithFilename).filename = path;
    return protobuf.parse(text, root, PARSE_OPTIONS);
  } catch (error) {
    const message = errorMessage(error);
    throw new ProtoParseError(message.includes(path) ? message : `${message} (${path})`, path);
  }
}

function resolveAll(root: Root): void {
  const [extension] = root.deferred;
  if (extension) {
    throw parseError(`Cannot resolve "extend ${extension.extend}"`, extension.filename);
  }
  resolveDeclarations(root);
  try {
    root.resolveAll();
  } catch (error) {
    throw parseError(errorMessage(error));
  }
}

function resolveWhatResolves(namespace: Namespace): void {
  for (const child of namespace.nestedArray) {
    if (child instanceof protobuf.Type) {
      for (const member of [...child.fieldsArray, ...child.oneofsArray]) tryResolve(member);
    } else if (child instanceof protobuf.Service) {
      for (const method of child.methodsArray) {
        method.resolvedRequestType = typeNamed(child, method.requestType);
        method.resolvedResponseType = typeNamed(child, method.responseType);
      }
    } else {
      tryResolve(child);
    }
    if (child instanceof protobuf.Namespace) resolveWhatResolves(child);
  }
}

function typeNamed(scope: Namespace, name: string): protobuf.Type | null {
  const found = scope.lookup(name, protobuf.Type);
  return found instanceof protobuf.Type ? found : null;
}

function tryResolve(object: ReflectionObject): void {
  try {
    object.resolve();
  } catch {
    // The import that was not found can declare any type name.
  }
}

function resolveDeclarations(namespace: Namespace): void {
  for (const child of namespace.nestedArray) {
    if (child instanceof protobuf.Type || child instanceof protobuf.Service) {
      try {
        child.resolveAll();
      } catch (error) {
        throw parseError(errorMessage(error), child.filename);
      }
    } else if (child instanceof protobuf.Namespace) {
      resolveDeclarations(child);
    }
  }
}

/**
 * protobuf.js puts file options on the package namespace (the root before `package`), shared by
 * every file of that package, so each call returns only what was added since the previous one.
 */
function createFileOptionsReader(
  root: Root,
): (pkg: string | undefined) => ProtoOptions | undefined {
  const seen = new Map<ReflectionObject, number>();
  return (pkg) => {
    const options: ProtoOptions = {};
    for (const owner of [root, pkg ? root.lookup(pkg) : null]) {
      if (!owner) continue;
      const parsed: unknown = owner.parsedOptions;
      const entries = Array.isArray(parsed) ? parsed : [];
      for (const entry of entries.slice(seen.get(owner) ?? 0)) {
        if (isRecord(entry)) Object.assign(options, entry);
      }
      seen.set(owner, entries.length);
    }
    return Object.keys(options).length > 0 ? options : undefined;
  };
}

function importCandidates(
  name: string,
  importer: string,
  importPaths: string[],
): Map<string, string> {
  const candidates = new Map<string, string>();
  for (const base of [...importPaths, dirname(importer)]) {
    const path = joinPath(base, name);
    if (path !== undefined && !candidates.has(path)) {
      candidates.set(path, importRootOf(path, [base]));
    }
  }
  return candidates;
}

function parentFolders(folder: string): string[] {
  const parents: string[] = [];
  for (let current = folder; current !== ''; ) {
    current = dirname(current);
    parents.push(current);
  }
  return parents;
}

function importRootOf(path: string, importPaths: string[]): string {
  for (const base of importPaths) {
    const folder = joinPath('', base);
    if (folder !== undefined && (folder === '' || path.startsWith(`${folder}/`))) return folder;
  }
  return '';
}

function addMissing(namespace: Namespace, nested: Record<string, AnyNestedObject>, file: string) {
  for (const [name, json] of Object.entries(nested)) {
    const existing = namespace.get(name);
    if (!existing) {
      namespace.addJSON({ [name]: json });
      const added = namespace.get(name);
      if (added) setFilename(added, file);
    } else if (existing instanceof protobuf.Namespace && 'nested' in json && json.nested) {
      addMissing(existing, json.nested, file);
    }
  }
}

function setFilename(object: ReflectionObject, file: string): void {
  if (
    object instanceof protobuf.Type ||
    object instanceof protobuf.Enum ||
    object instanceof protobuf.Service
  ) {
    object.filename = file;
  }
  if (object instanceof protobuf.Namespace) {
    object.nestedArray.forEach((child) => setFilename(child, file));
  }
}

function detectSyntax(source: string): Pick<ProtoDefinition, 'syntax' | 'edition'> {
  const tokens = protobuf.tokenize(source, true);
  const keyword = tokens.next();
  if (keyword !== 'syntax' && keyword !== 'edition') return { syntax: 'proto2' };
  tokens.skip('=');
  // A string literal is tokenized as quote, content, quote.
  tokens.next();
  const value = tokens.next() ?? '';
  return keyword === 'edition'
    ? { syntax: 'editions', edition: value }
    : { syntax: value === 'proto3' ? 'proto3' : 'proto2' };
}

function parseError(message: string, file?: string | null): ProtoParseError {
  return new ProtoParseError(file ? `${message} (${file})` : message, file ?? undefined);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
