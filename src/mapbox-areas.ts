import type { Metric, Region, RegionStat, Warning } from '../shared/types';
import { heatBreaks } from './claims-heat';
import type { MapGeometry } from './map-geometry';
import { severity, warningsForRegion } from '../shared/weather';
import { weatherAreaColors } from './weather-fill';

export const mapboxHeatAreaColors = ['#d8eaf7', '#a8d2ec', '#75b6df', '#428fca', '#17689f'];

export type StyledMapGeometry = Omit<MapGeometry, 'features'> & {
  features: (Omit<MapGeometry['features'][number], 'properties'> & {
    properties: MapGeometry['features'][number]['properties'] & { fillColor: string };
  })[];
};

export function buildMapboxAreaData(
  geometry: MapGeometry,
  regions: RegionStat[],
  metric: Metric,
  heatVisible: boolean,
  weatherVisible = false,
  warnings: Warning[] = [],
  allRegions: Region[] = [],
): StyledMapGeometry {
  const byCode = new Map(regions.map(region => [region.adcode, region]));
  const allRegionsByCode = new Map(allRegions.map(region => [region.adcode, region]));
  const breaks = heatBreaks(regions, metric);
  return {
    ...geometry,
    features: geometry.features.map(feature => {
      const region = byCode.get(String(feature.properties.adcode));
      const area = allRegionsByCode.get(String(feature.properties.adcode));
      const value = metric === 'amount' ? region?.paidFen ?? 0 : region?.count ?? 0;
      const areaWarnings = area ? warningsForRegion(warnings, area) : [];
      const highestWarning = areaWarnings.reduce<Warning | undefined>((highest, warning) =>
        !highest || severity[warning.level] > severity[highest.level] ? warning : highest, undefined);
      const fillColor = weatherVisible
        ? highestWarning ? weatherAreaColors[highestWarning.level] : '#eaf2f8'
        : heatVisible && region && value > 0
          ? mapboxHeatAreaColors[Math.min(mapboxHeatAreaColors.length - 1, breaks.filter(breakpoint => value >= breakpoint).length)]
          : '#eaf2f8';
      return { ...feature, properties: { ...feature.properties, fillColor } };
    }),
  };
}
