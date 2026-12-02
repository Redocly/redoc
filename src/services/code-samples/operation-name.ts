/** The name of an operation in host events: its summary, else `METHOD path`. */
export function operationName({
  method,
  path,
  summary,
}: {
  method: string;
  path: string;
  summary?: string;
}): string {
  return summary || `${method.toUpperCase()} ${path}`;
}
