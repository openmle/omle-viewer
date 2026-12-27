// Round the mantissa only. Stripping trailing zeroes from the entire string
// would turn 1000 into 1 and could even change a scientific exponent.
export function formatNumber(value: number): string {
  if (Number.isNaN(value)) return 'NaN';
  if (!Number.isFinite(value)) return value > 0 ? '+∞' : '−∞';
  if (Number.isInteger(value)) return String(value);
  if (Math.abs(value) >= 1e4 || Math.abs(value) < 0.001) return value.toExponential(3);
  return String(Number(value.toPrecision(4)));
}
