import type { ForecastRisk, Metric, Region, RegionStat, Warning } from '../shared/types';
import { heatBreaks } from './claims-heat';
import type { MapGeometry } from './map-geometry';
import { severity } from '../shared/weather';
import { weatherAreaColors } from './weather-fill';

export const mapboxHeatAreaColors = ['#eff3ff', '#bdd7e7', '#6baed6', '#3182bd', '#08519c'];
const mapboxNoDataAreaColor = '#e6eaee';
const mapboxBaseAreaColor = '#eaf2f8';
const forecastFocusColor = '#f1b85b';
const forecastExtremeColor = '#e56b5d';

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
  forecastRisks: ForecastRisk[] = [],
  forecastReady = false,
): StyledMapGeometry {
  const byCode = new Map(regions.map(region => [region.adcode, region]));
  const allRegionsByCode = new Map(allRegions.map(region => [region.adcode, region]));
  const breaks = heatBreaks(regions, metric);
  const warningsByArea = new Map<string, Warning[]>();
  const forecastByArea = new Map<string, ForecastRisk[]>();
  function indexByArea<T>(index: Map<string, T[]>, key: string | undefined, item: T) {
    if (!key) return;
    const items = index.get(key);
    if (items) items.push(item);
    else index.set(key, [item]);
  }
  if (weatherVisible && !forecastReady) {
    for (const warning of warnings) {
      indexByArea(warningsByArea, warning.provinceCode ? `province:${warning.provinceCode}` : undefined, warning);
      indexByArea(warningsByArea, warning.cityCode ? `city:${warning.cityCode}` : undefined, warning);
      indexByArea(warningsByArea, warning.districtCode ? `district:${warning.districtCode}` : undefined, warning);
    }
  }
  if (weatherVisible && forecastReady) {
    for (const risk of forecastRisks) {
      indexByArea(forecastByArea, `province:${risk.provinceCode}`, risk);
      indexByArea(forecastByArea, `region:${risk.regionCode}`, risk);
    }
  }
  return {
    ...geometry,
    features: geometry.features.map(feature => {
      const region = byCode.get(String(feature.properties.adcode));
      const area = allRegionsByCode.get(String(feature.properties.adcode));
      const value = metric === 'amount' ? region?.paidFen ?? 0 : region?.count ?? 0;
      const areaWarnings = area && weatherVisible && !forecastReady
        ? warningsByArea.get(`${area.level}:${area.adcode}`) || []
        : [];
      const highestWarning = areaWarnings.reduce<Warning | undefined>((highest, warning) =>
        !highest || severity[warning.level] > severity[highest.level] ? warning : highest, undefined);
      const areaForecastRisks = area && weatherVisible && forecastReady
        ? forecastByArea.get(`${area.level === 'province' ? 'province' : 'region'}:${area.adcode}`) || []
        : [];
      const highestForecastRisk = areaForecastRisks.some(risk => risk.severity === 'extreme') ? 'extreme' : areaForecastRisks.length ? 'focus' : undefined;
      const fillColor = weatherVisible
        ? forecastReady
          ? highestForecastRisk === 'extreme' ? forecastExtremeColor : highestForecastRisk === 'focus' ? forecastFocusColor : mapboxBaseAreaColor
          : highestWarning ? weatherAreaColors[highestWarning.level] : mapboxBaseAreaColor
        : heatVisible
          ? region && value > 0
            ? mapboxHeatAreaColors[Math.min(mapboxHeatAreaColors.length - 1, breaks.filter(breakpoint => value >= breakpoint).length)]
            : mapboxNoDataAreaColor
          : mapboxBaseAreaColor;
      return { ...feature, properties: { ...feature.properties, fillColor } };
    }),
  };
}
