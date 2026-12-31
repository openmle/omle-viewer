import type { Expression } from '@openmle/omle';

export function formatExpr(expr: Expression, resolve?: (name: string, field?: string) => string): string {
  if (expr.literal != null) {
    const s = expr.literal;
    if (s.double_value !== undefined) return String(s.double_value);
    if (s.float_value !== undefined) return String(s.float_value);
    if (s.int_value !== undefined) return String(s.int_value);
    if (s.bool_value !== undefined) return String(s.bool_value);
    if (s.string_value !== undefined) return `"${s.string_value}"`;
    return '?';
  }
  if (expr.ref != null) {
    const name = expr.ref.value ?? '?';
    if (resolve) return resolve(name, expr.ref.field || undefined);
    return expr.ref.field ? `${name}.${expr.ref.field}` : name;
  }
  if (expr.apply != null) {
    const fn = expr.apply.function ?? '';
    const baseName = fn.split('.').pop()?.toLowerCase() ?? fn;
    const args = expr.apply.arguments ?? [];
    const fmtArgs = args.map(arg => formatExpr(arg, resolve));
    if (args.length === 2) {
      const [a, b] = fmtArgs;
      switch (baseName) {
        case 'add': case 'plus':                    return `(${a} + ${b})`;
        case 'subtract': case 'sub': case 'minus':  return `(${a} - ${b})`;
        case 'multiply': case 'mul':                return `(${a} * ${b})`;
        case 'divide': case 'div':                  return `(${a} / ${b})`;
        case 'pow': case 'power':                   return `(${a} ** ${b})`;
        case 'mod':                                 return `(${a} % ${b})`;
        case 'and':                                 return `(${a} && ${b})`;
        case 'or':                                  return `(${a} || ${b})`;
        case 'lt': case 'less_than':                return `(${a} < ${b})`;
        case 'le': case 'less_or_equal':            return `(${a} <= ${b})`;
        case 'gt': case 'greater_than':             return `(${a} > ${b})`;
        case 'ge': case 'greater_or_equal':         return `(${a} >= ${b})`;
        case 'eq': case 'equal':                    return `(${a} == ${b})`;
        case 'ne': case 'not_equal':                return `(${a} != ${b})`;
      }
    }
    if (args.length === 1) {
      const [a] = fmtArgs;
      if (baseName === 'neg' || baseName === 'negate') return `(-${a})`;
      if (baseName === 'not')  return `(!${a})`;
      if (baseName === 'abs')  return `|${a}|`;
    }
    return `${baseName}(${fmtArgs.join(', ')})`;
  }
  return '?';
}
