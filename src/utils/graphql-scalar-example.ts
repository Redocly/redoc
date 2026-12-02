export function getScalarExample(typeName: string): unknown {
  switch (typeName) {
    case 'Int':
      return 40;
    case 'Float':
      return 40.0;
    case 'String':
      return 'Example String';
    case 'Boolean':
      return true;
    case 'ID':
      return '9cfb1c81-4c79-452f-b1f5-8ee6571276b4';
    default:
      return 'Example Custom Scalar';
  }
}
