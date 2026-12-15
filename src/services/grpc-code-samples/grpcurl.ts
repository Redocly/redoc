import type { GrpcSampleInput } from './types.js';

import { importNameOf, importRootsOf } from './names.js';

/** grpcurl takes the proto3 JSON sample as it is; streaming requests read messages from stdin. */
export function generateGrpcurl({ call, sample, files, address, tls }: GrpcSampleInput): string {
  const json = JSON.stringify(sample ?? {}, null, 2);
  const target = `${address} ${call.service}/${call.method}`;
  const flags = [
    tls ? 'grpcurl' : 'grpcurl -plaintext',
    ...importRootsOf(files).map((root) => `  -import-path ${shellWord(root)}`),
    `  -proto ${shellWord(importNameOf(call.file, files))}`,
  ];

  if (call.kind === 'client-stream' || call.kind === 'bidi-stream') {
    return `${[...flags, '  -d @', `  ${target} <<'EOM'`].join(' \\\n')}\n${json}\nEOM`;
  }
  const data = shellQuote(json).replaceAll('\n', '\n  ');
  return [...flags, `  -d ${data}`, `  ${target}`].join(' \\\n');
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function shellWord(value: string): string {
  return /^[\w./-]+$/.test(value) ? value : shellQuote(value);
}
