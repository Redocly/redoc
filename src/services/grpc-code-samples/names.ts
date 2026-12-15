import type { GrpcFileInfo } from '../../types/proto.js';

export type GrpcFiles = Record<string, GrpcFileInfo>;

export function packageOf(file: string | undefined, files: GrpcFiles): string {
  return (file && files[file]?.package) || '';
}

export function importRootsOf(files: GrpcFiles): string[] {
  const roots = Object.values(files).flatMap(({ importRoot }) =>
    importRoot === undefined ? [] : [importRoot || '.'],
  );
  return [...new Set(roots)];
}

export function importNameOf(file: string, files: GrpcFiles): string {
  const root = files[file]?.importRoot;
  return root ? file.slice(root.length + 1) : file;
}

/** `cafe.v1.Order.Line` in package `cafe.v1` is `Order.Line`. */
export function relativeName(fullName: string, pkg: string): string {
  return pkg && fullName.startsWith(`${pkg}.`) ? fullName.slice(pkg.length + 1) : fullName;
}

/** The parent scope of a nested declaration: `Order` for `Order.Status`, `''` at the top level. */
export function parentName(relative: string): string {
  const index = relative.lastIndexOf('.');
  return index === -1 ? '' : relative.slice(0, index);
}

/** protoc-gen-go's `GoCamelCase`: `menu_item_id` is `MenuItemId`, `Order.Line` is `Order_Line`. */
export function goCamelCase(name: string): string {
  let result = '';
  for (let index = 0; index < name.length; index++) {
    const char = name[index];
    const next = name[index + 1] ?? '';
    if (char === '.' && isLower(next)) continue;
    if (char === '.') {
      result += '_';
    } else if (char === '_' && (index === 0 || name[index - 1] === '.')) {
      result += 'X';
    } else if (char === '_' && isLower(next)) {
      continue;
    } else if (isDigit(char)) {
      result += char;
    } else {
      result += char.toUpperCase();
      while (isLower(name[index + 1] ?? '')) result += name[++index];
    }
  }
  return result;
}

export type GoPackage = { importPath: string; alias: string };

/** The import of a file's generated Go package, from `go_package` (`path;name`) when it is set. */
export function goPackageOf(file: string | undefined, files: GrpcFiles): GoPackage {
  const pkg = packageOf(file, files);
  const option = file ? files[file]?.goPackage : undefined;
  if (option) {
    const [importPath, name] = option.split(';');
    return { importPath, alias: name || goAlias(pkg) };
  }
  return { importPath: `example.com/gen/${pkg.replaceAll('.', '/')}`, alias: goAlias(pkg) };
}

/** buf's convention: the last two package segments when the last is a version (`cafev1`). */
function goAlias(pkg: string): string {
  const segments = pkg.split('.').filter(Boolean);
  const last = segments.at(-1) ?? 'pb';
  const name = /^v\d/.test(last) && segments.length > 1 ? `${segments.at(-2)}${last}` : last;
  return name.toLowerCase().replaceAll(/[^a-z0-9]/g, '');
}

export type PythonModule = { name: string; importLine: string };

/** grpcio-tools output for a file: `temporal/api/x/v1/service.proto` is `temporal.api.x.v1.service_pb2`. */
export function pythonModuleOf(
  file: string,
  files: GrpcFiles,
  suffix: '_pb2' | '_pb2_grpc',
): PythonModule {
  const segments = importNameOf(file, files)
    .replace(/\.proto$/, '')
    .replaceAll('-', '_')
    .split('/');
  const name = `${segments.pop()}${suffix}`;
  return {
    name,
    importLine:
      segments.length > 0 ? `from ${segments.join('.')} import ${name}` : `import ${name}`,
  };
}

function isLower(char: string): boolean {
  return char >= 'a' && char <= 'z';
}

function isDigit(char: string): boolean {
  return char >= '0' && char <= '9';
}
