import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoWeather, registry } from '../server/data.js';
import { activeRisks, riskCalendar, riskDurations, severity, warningsForRegion } from '../shared/weather.js';
import { buildWeatherMarkers, type Point } from '../src/weather-layout.js';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WeatherOverlay } from '../src/WeatherOverlay.js';

const weather = createDemoWeather();
const regions = [...registry.provinces, ...registry.cities, ...registry.districts];
const project = ([x, y]: Point): Point => [(x - 70) * 20, (55 - y) * 20 + 100];
const options = { code: '100000', zoom: 1, regions, warnings: weather.warnings, project, width: 1600, height: 1200, labels: [] };

test('national clusters retain every event once, count unique districts and show highest severity', () => {
  const markers = buildWeatherMarkers(options);
  assert.equal(markers.length, new Set(weather.warnings.map(w => w.provinceCode)).size);
  assert.deepEqual(markers.flatMap(m => m.warnings.map(w => w.id)).sort(), weather.warnings.map(w => w.id).sort());
  for (const marker of markers) {
    assert.equal(severity[marker.highest.level], Math.max(...marker.warnings.map(w => severity[w.level])));
    assert.equal(marker.count, new Set(marker.warnings.map(w => w.districtCode)).size);
    assert(marker.clustered);
  }
});

test('zoom separates to district points with stable identities, no duplicate events', () => {
  const markers = buildWeatherMarkers({ ...options, zoom: 3.2 });
  assert.equal(markers.length, new Set(weather.warnings.map(w => w.districtCode)).size);
  assert(markers.every(m => !m.clustered && m.count === 1 && m.region.level === 'district'));
  assert.deepEqual(markers.flatMap(m => m.warnings.map(w => w.id)).sort(), weather.warnings.map(w => w.id).sort());
  assert.deepEqual(buildWeatherMarkers({ ...options, zoom: 3.2 }).map(m => m.id), markers.map(m => m.id));
});

test('all zoom levels anchor to the highest event location, never an administrative center or average', () => {
  for (const code of ['100000', '330000', '330100']) {
    const warnings = weather.warnings.filter(w => code === '100000' || w.provinceCode === code || w.cityCode === code);
    for (const zoom of [1, 1.6, 1.8, 2.8, 3.2]) {
      const markers = buildWeatherMarkers({ ...options, code, zoom, warnings });
      assert.deepEqual(markers.flatMap(m => m.warnings.map(w => w.id)).sort(), warnings.map(w => w.id).sort());
      for (const marker of markers) assert.deepEqual(marker.anchor, project(marker.highest.location));
      const reversed = buildWeatherMarkers({ ...options, code, zoom, warnings: [...warnings].reverse() });
      assert.deepEqual(reversed, markers);
    }
  }
});

test('national visibility is decided by event location even if the province center is outside the viewport', () => {
  const warning = weather.warnings[0];
  const shiftedRegions = regions.map(region => region.level === 'district' ? region : { ...region, center: [-999, -999] as Point });
  const markers = buildWeatherMarkers({ ...options, regions: shiftedRegions, warnings: [warning] });
  assert.equal(markers.length, 1);
  assert.deepEqual(markers[0].anchor, project(warning.location));
  assert.deepEqual(buildWeatherMarkers({ ...options, warnings: [{ ...warning, location: [-999, -999] }] }), []);
});

test('overlay draws displaced connectors from the real anchor and omits them for undisplaced markers', () => {
  const marker = buildWeatherMarkers({ ...options, warnings: [weather.warnings[0]] })[0];
  const render = (point: Point) => renderToStaticMarkup(createElement(WeatherOverlay, {
    markers: [{ ...marker, anchor: [400, 300], point }], visible: true, reducedMotion: true, onSelect: () => {},
  }));
  assert.match(render([450, 350]), /<line x1="400" y1="300" x2="450" y2="350"/);
  assert.match(render([450, 350]), /<circle cx="400" cy="300"/);
  assert.doesNotMatch(render([400, 300]), /<line /);
});

test('offset clears a label at the geographic anchor, preserving a connector to true position', () => {
  const warnings = weather.warnings.filter(w => w.provinceCode === '230000');
  const marker = buildWeatherMarkers({ ...options, warnings, project: () => [400, 300], labels: [{ x: 370, y: 290, width: 60, height: 20 }] })[0];
  assert.deepEqual(marker.anchor, [400, 300]);
  assert(marker.point[0] + 39 <= 370 || marker.point[0] - 39 >= 430 || marker.point[1] + 23 <= 290 || marker.point[1] - 23 >= 310);
});

test('multi-city cluster uses a shared province; municipalities can resolve district markers', () => {
  const warnings = weather.warnings.filter(w => w.provinceCode === '330000');
  const cluster = buildWeatherMarkers({ ...options, code: '330000', warnings, project: () => [400, 300] });
  assert.equal(cluster.length, 1); assert.equal(cluster[0].region.adcode, '330000');
  const beijing = { ...weather.warnings[0], provinceCode: '110000', cityCode: '110000', districtCode: '110101', location: [116.4, 39.9] as Point };
  const direct = buildWeatherMarkers({ ...options, code: '110000', zoom: 3.2, warnings: [beijing] });
  assert.equal(direct[0].region.adcode, '110101');
});

test('weather window excludes expired/outside events and duration deduplicates same-day locations', () => {
  const dates = weather.riskWindow;
  const fixture = [
    { ...weather.warnings[0], id: 'a', riskDates: [dates[0], dates[1], dates[3]], expiresAt: `${dates[6]}T23:59:59+08:00` },
    { ...weather.warnings[0], id: 'b', districtCode: '330106', riskDates: [dates[0], dates[1]], expiresAt: `${dates[6]}T23:59:59+08:00` },
  ];
  const duration = riskDurations(fixture, dates)[0];
  assert.equal(duration.days, 3); assert.equal(duration.consecutive, 2);
  assert.equal(riskCalendar(fixture, dates).length, 7);
  assert.equal(riskCalendar(fixture, dates)[0].kinds.length, 1);
  assert.equal(riskCalendar(fixture, dates)[2].highest, undefined);
  const active = activeRisks([...fixture, { ...fixture[0], id: 'expired', expiresAt: '2000-01-01' }, { ...fixture[0], id: 'outside', riskDates: ['2000-01-01'] }], dates, Date.parse(`${dates[0]}T12:00:00+08:00`));
  assert.deepEqual(active.map(w => w.id), ['a', 'b']);
  assert.equal(warningsForRegion(fixture, regions.find(r => r.adcode === '330106')!).length, 1);
});
