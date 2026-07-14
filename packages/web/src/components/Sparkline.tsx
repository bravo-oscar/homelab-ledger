import { useId } from 'react';
import { buildSparkline } from '../lib/sparkline.js';
import type { MetricSeries } from '../types.js';

type SparklineProps = {
  values: MetricSeries;
  color?: string;
  domain?: [number, number];
  width?: number;
  height?: number;
};

// Colors are applied via style so CSS variables (theme tokens) work — SVG
// presentation attributes don't resolve var().
export function Sparkline({ values, color = 'var(--chart-blue)', domain, width = 220, height = 44 }: SparklineProps) {
  const gradientId = useId();
  const geo = buildSparkline(values, width, height, domain);
  if (!geo.path) return <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" role="img" aria-label="no data"><line x1="0" y1={height / 2} x2={width} y2={height / 2} style={{ stroke: 'var(--chart-baseline)' }} strokeDasharray="3 4" /></svg>;
  return <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} width="100%" height={height} preserveAspectRatio="none" role="img" aria-label="metric trend">
    <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" style={{ stopColor: color, stopOpacity: 0.28 }} /><stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} /></linearGradient></defs>
    {geo.areaPath && <path d={geo.areaPath} fill={`url(#${gradientId})`} stroke="none" />}
    <path d={geo.path} fill="none" style={{ stroke: color }} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    {geo.lastPoint && <circle cx={geo.lastPoint.x} cy={geo.lastPoint.y} r="2.6" style={{ fill: color }} />}
  </svg>;
}
