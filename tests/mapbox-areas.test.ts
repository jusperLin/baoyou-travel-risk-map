import assert from 'node:assert/strict';
import test from 'node:test';
import type { Region, RegionStat, Warning } from '../shared/types';
import { mapboxHeatAreaColors, buildMapboxAreaData } from '../src/mapbox-areas';
import type { MapGeometry } from '../src/map-geometry';

const geometry: MapGeometry = {
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: { adcode: 330100, name: '杭州市', center: [120.15, 30.28], centroid: [120.15, 30.28] },
    geometry: { type: 'Polygon', coordinates: [[[120, 30], [121, 30], [121, 31], [120, 30]]] } }],
};
const region: RegionStat = { adcode: '330100', name: '杭州市', provinceCode: '330000', parentCode: '330000', level: 'city', center: [120.15, 30.28], count: 20, paidFen: 5000 };
const allRegions: Region[] = [region];
const warning: Warning = { id: 'weather-1', cityCode: '330100', cityName: '杭州市', title: '暴雨风险情景', kind: 'rain', level: '红色',
  issuedAt: '2026-10-27T00:00:00+08:00', expiresAt: '2026-10-30T23:59:59+08:00', description: '演示天气情景', provinceCode: '330000',
  districtCode: '330102', districtName: '上城区', location: [120.15, 30.28], riskDates: ['2026-10-27'] };

test('Mapbox area colors join summaries by adcode without mutating local boundaries', () => {
  const original = structuredClone(geometry);
  const result = buildMapboxAreaData(geometry, [region], 'count', true);
  assert.equal(result.features[0].properties.fillColor, mapboxHeatAreaColors.at(-1));
  assert.deepEqual(geometry, original);
});

test('Mapbox weather fill uses warning severity and a light base color for other regions', () => {
  const colored = buildMapboxAreaData(geometry, [region], 'count', true, true, [warning], allRegions);
  const clear = buildMapboxAreaData(geometry, [region], 'count', true, true, [], allRegions);
  assert.equal(colored.features[0].properties.fillColor, '#f28b91');
  assert.equal(clear.features[0].properties.fillColor, '#eaf2f8');
});
