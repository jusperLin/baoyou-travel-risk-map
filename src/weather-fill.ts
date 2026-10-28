import type { Region, Warning } from '../shared/types';
import { severity, warningsForRegion } from '../shared/weather';

export const weatherAreaColors: Record<Warning['level'], string> = {
  红色: '#f28b91', 橙色: '#f8b263', 黄色: '#f5d76e', 蓝色: '#8cbff1',
};
export const noWeatherAreaColor = '#171b22';

export function weatherAreaColor(region: Region, warnings: Warning[]) {
  const highest = warningsForRegion(warnings, region).reduce<Warning | undefined>(
    (top, warning) => !top || severity[warning.level] > severity[top.level] ? warning : top, undefined,
  );
  return highest ? weatherAreaColors[highest.level] : noWeatherAreaColor;
}
