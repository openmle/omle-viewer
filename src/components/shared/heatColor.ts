// Use the same diverging scale for matrix cells and the neural network legend.
// Dark mode keeps the whole scale dark enough for overlaid numeric labels.
export function darkHeatColor(t: number): string {
  const end = t < 0.5 ? 'var(--t-heat-low)' : 'var(--t-heat-high)';
  const intensity = Math.min(1, Math.abs(2 * t - 1));
  return `color-mix(in srgb, var(--t-heat-mid), ${end} ${intensity * 100}%)`;
}

export function lightHeatColor(t: number): string {
  const r = Math.round(t < 0.5 ? 180 * (2 * t) : 180 + 75 * (2 * t - 1));
  const g = Math.round(t < 0.5 ? 180 * (2 * t) : 255 - 75 * (2 * t - 1));
  const b = Math.round(t < 0.5 ? 255 - 75 * (2 * t) : 255 * (1 - (2 * t - 1)));
  return `rgb(${r},${g},${b})`;
}
