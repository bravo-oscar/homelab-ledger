export type SparklineGeometry = { path: string; areaPath: string; lastPoint: { x: number; y: number } | null };

// Build an SVG polyline (and a filled-area variant) from a numeric series.
// Nulls are gaps: the line breaks rather than dropping to zero. The series is
// scaled to [0, width] x [0, height] using min/max, or `domain` when given
// (e.g. [0, 1] for a fraction so flat-but-high lines still read as high).
export function buildSparkline(values: Array<number | null>, width: number, height: number, domain?: [number, number]): SparklineGeometry {
  const defined = values.filter((value): value is number => value !== null);
  if (defined.length === 0 || width <= 0 || height <= 0) return { path: '', areaPath: '', lastPoint: null };

  const min = domain ? domain[0] : Math.min(...defined);
  const max = domain ? domain[1] : Math.max(...defined);
  const span = max - min || 1;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const yOf = (value: number) => height - ((value - min) / span) * height;

  let path = '';
  let penDown = false;
  let lastPoint: { x: number; y: number } | null = null;
  values.forEach((value, index) => {
    if (value === null) { penDown = false; return; }
    const x = index * step;
    const y = yOf(value);
    path += `${penDown ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)} `;
    penDown = true;
    lastPoint = { x, y };
  });

  // Area fill only makes sense for a single continuous run; build it from the
  // defined points and close down to the baseline.
  const points = values.map((value, index) => (value === null ? null : { x: index * step, y: yOf(value) })).filter((point): point is { x: number; y: number } => point !== null);
  const areaPath = points.length > 1
    ? `M${points[0].x.toFixed(2)},${height} ${points.map(point => `L${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ')} L${points[points.length - 1].x.toFixed(2)},${height} Z`
    : '';

  return { path: path.trim(), areaPath, lastPoint };
}
