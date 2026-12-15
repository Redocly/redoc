// OpenAPI Responses Object keys we treat as real responses: a numeric status code,
// `default`, or an `Nxx` range wildcard. Everything else (vendor `x-*` extensions, stray
// keys) is excluded from response lists, tabs, and samples.
export function isStatusCode(code: string): boolean {
  return code === 'default' || /^\d+$/.test(code) || /^[1-5]xx$/i.test(code);
}

/**
 * The status-code keys of a Responses Object in display order: ascending codes, each `Nxx`
 * range after the specific codes of its class, `default` last.
 */
export function sortedStatusCodes(responses: object): string[] {
  return Object.keys(responses)
    .filter(isStatusCode)
    .sort((a, b) => statusCodeRank(a) - statusCodeRank(b));
}

function statusCodeRank(code: string): number {
  if (code === 'default') return Infinity;
  return /^\d+$/.test(code) ? Number(code) : Number(code[0]) * 100 + 99.5;
}
