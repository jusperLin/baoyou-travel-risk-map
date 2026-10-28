import type { Metric, RegionStat } from '../shared/types';
import type { Point } from './weather-layout';

export type HeatPoint = { x: number; y: number; weight: number; value: number };

// 暗色地图上由石墨灰过渡到橙红，保留热度递增的语义。
export const heatAreaColors = ['#333b45', '#755a45', '#ba7a47', '#e66e47', '#d94b59'];

export function claimValue(region: RegionStat, metric: Metric) { return metric === 'amount' ? (region.paidFen ?? 0) : (region.count ?? 0); }

/** Quantile breaks shared by the map fills and the legend's visual scale. */
export function heatBreaks(regions: RegionStat[], metric: Metric) {
  const values = regions.map(region => claimValue(region, metric)).filter((value): value is number => value !== null && value > 0).sort((a, b) => a - b);
  return heatAreaColors.slice(1).map((_, index) => values[Math.min(values.length - 1, Math.floor(values.length * (index + 1) / heatAreaColors.length))] || 0);
}

export function heatAreaColor(value: number, breaks: number[]) {
  if (value <= 0) return '#171b22';
  return heatAreaColors[Math.min(heatAreaColors.length - 1, breaks.filter(breakpoint => value >= breakpoint).length)];
}

export function buildClaimsHeatPoints(regions: RegionStat[], metric: Metric, project: (point: Point) => Point | undefined, width: number, height: number): HeatPoint[] {
  const values = regions.map(region => claimValue(region, metric)).filter((value): value is number => value !== null && value > 0);
  const maximum = Math.max(0, ...values);
  if (!maximum) return [];
  const minimum = Math.min(...values);
  const low = Math.log1p(minimum), span = Math.max(.0001, Math.log1p(maximum) - low);
  return regions.flatMap(region => {
    const value = claimValue(region, metric) ?? 0;
    if (value <= 0) return [];
    const point = project(region.center);
    if (!point || !point.every(Number.isFinite) || point[0] < -120 || point[0] > width + 120 || point[1] < -120 || point[1] > height + 120) return [];
    return [{ x: point[0], y: point[1], value, weight: Math.sqrt((Math.log1p(value) - low) / span) }];
  });
}
