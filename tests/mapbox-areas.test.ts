import assert from 'node:assert/strict';
import test from 'node:test';
import type { ForecastRisk, Region, RegionStat, Warning } from '../shared/types';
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
  assert.deepEqual(mapboxHeatAreaColors, ['#eff3ff', '#bdd7e7', '#6baed6', '#3182bd', '#08519c']);
  assert.equal(result.features[0].properties.fillColor, mapboxHeatAreaColors.at(-1));
  assert.deepEqual(geometry, original);
});

test('Mapbox claims use neutral gray for zero or missing summaries', () => {
  const zero = buildMapboxAreaData(geometry, [{ ...region, count: 0 }], 'count', true);
  const missing = buildMapboxAreaData(geometry, [], 'count', true);
  assert.equal(zero.features[0].properties.fillColor, '#e6eaee');
  assert.equal(missing.features[0].properties.fillColor, '#e6eaee');
});

test('Mapbox weather fill uses warning severity and a light base color for other regions', () => {
  const colored = buildMapboxAreaData(geometry, [region], 'count', true, true, [warning], allRegions);
  const clear = buildMapboxAreaData(geometry, [region], 'count', true, true, [], allRegions);
  assert.equal(colored.features[0].properties.fillColor, '#f28b91');
  assert.equal(clear.features[0].properties.fillColor, '#eaf2f8');
});

test('weather fill indexes retain province, city, and district warning matching', () => {
  const province = { ...region, adcode: '330000', name: '浙江省', level: 'province' as const };
  const district = { ...region, adcode: '330102', name: '上城区', level: 'district' as const };
  const provinceWarning = { ...warning, id: 'province-warning', provinceCode: '330000', cityCode: '', districtCode: '' };
  const cityWarning = { ...warning, id: 'city-warning', provinceCode: '', districtCode: '' };
  const districtWarning = { ...warning, id: 'district-warning', provinceCode: '', cityCode: '' };
  const result = buildMapboxAreaData(geometry, [region], 'count', true, true,
    [provinceWarning, cityWarning, districtWarning], [province, region, district]);

  assert.equal(result.features[0].properties.fillColor, '#f28b91');
});

test('forecast highlight levels use independent colors and never inherit official warning colors', () => {
  const forecastRisk: ForecastRisk = {
    id: '330100-2026-11-09-heat', regionCode: '330100', provinceCode: '330000', regionName: '杭州市',
    location: [120.15, 30.28], date: '2026-11-09', kind: 'heat', severity: 'extreme', title: '高温',
    reason: '最高气温 38℃，达到 37℃ 极端阈值', condition: '晴', min: 26, max: 38, wind: '3级', forecastLocation: '杭州市代表坐标附近',
  };
  const colored = buildMapboxAreaData(geometry, [region], 'count', true, true, [], allRegions, [forecastRisk], true);
  const clear = buildMapboxAreaData(geometry, [region], 'count', true, true, [], allRegions, [], true);
  assert.equal(colored.features[0].properties.fillColor, '#e56b5d');
  assert.equal(clear.features[0].properties.fillColor, '#eaf2f8');
});

test('forecast risk index preserves province coverage for province and city geometry', () => {
  const provinceGeometry: MapGeometry = {
    ...geometry,
    features: [{ ...geometry.features[0], properties: { ...geometry.features[0].properties, adcode: '330000', name: '浙江省' } }],
  };
  const province = { ...region, adcode: '330000', name: '浙江省', level: 'province' as const };
  const forecastRisk: ForecastRisk = {
    id: '330000-2026-11-09-heat', regionCode: '330100', provinceCode: '330000', regionName: '杭州市',
    location: [120.15, 30.28], date: '2026-11-09', kind: 'heat', severity: 'extreme', title: '高温',
    reason: '最高气温 38℃，达到 37℃ 极端阈值', condition: '晴', min: 26, max: 38, wind: '3级', forecastLocation: '杭州市代表坐标附近',
  };
  const cityResult = buildMapboxAreaData(geometry, [region], 'count', true, true, [], [region], [forecastRisk], true);
  const provinceResult = buildMapboxAreaData(provinceGeometry, [province], 'count', true, true, [], [province], [forecastRisk], true);

  assert.equal(cityResult.features[0].properties.fillColor, '#e56b5d');
  assert.equal(provinceResult.features[0].properties.fillColor, '#e56b5d');
});

test('hidden weather sources do not change claims heat fill output', () => {
  const claimsOnly = buildMapboxAreaData(geometry, [region], 'count', true);
  const hiddenWeather = buildMapboxAreaData(geometry, [region], 'count', true, false, [warning], allRegions, [], false);

  assert.equal(hiddenWeather.features[0].properties.fillColor, claimsOnly.features[0].properties.fillColor);
});
