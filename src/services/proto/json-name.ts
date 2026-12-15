export function toJsonName(name: string): string {
  let result = '';
  let upperNext = false;
  for (const char of name) {
    if (char === '_') {
      upperNext = true;
    } else {
      result += upperNext ? char.toUpperCase() : char;
      upperNext = false;
    }
  }
  return result;
}
