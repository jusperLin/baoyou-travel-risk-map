import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { commercialMainland, insetPath, nationalMainland, type MapGeometry } from '../src/map-geometry.js';

const source = JSON.parse(readFileSync(new URL('../public/maps/100000.json', import.meta.url), 'utf8')) as MapGeometry;

test('national overview retains all provinces and Hainan island, leaving source coordinates intact', () => {
  const before = JSON.stringify(source);
  const mainland = nationalMainland(source);
  assert.equal(mainland.features.length, 34);
  assert.deepEqual(mainland.features.map(f => f.properties.name), source.features.filter(f => f.properties.name).map(f => f.properties.name));
  const hainan = mainland.features.find(f => f.properties.name === '海南省')!;
  assert(hainan.geometry.coordinates.length > 0);
  assert.equal(JSON.stringify(source), before);
});

test('commercial mainland map contains only the 31 mainland province-level divisions', () => {
  const before = JSON.stringify(source);
  const mainland = commercialMainland(source);
  assert.equal(mainland.features.length, 31);
  assert(mainland.features.some(feature => feature.properties.name === '海南省'));
  assert(!mainland.features.some(feature => ['台湾省', '香港特别行政区', '澳门特别行政区'].includes(feature.properties.name)));
  assert.equal(JSON.stringify(source), before);
});

test('inset renders both polygon formats including all original island and maritime-boundary rings', () => {
  assert(source.features.some(f => f.geometry.type === 'Polygon'));
  assert(source.features.some(f => f.geometry.type === 'MultiPolygon'));
  for (const feature of source.features) {
    const path = insetPath(feature);
    const rings = feature.geometry.type === 'Polygon' ? feature.geometry.coordinates.length : feature.geometry.coordinates.reduce((sum, polygon) => sum + polygon.length, 0);
    assert.equal((path.match(/M/g) || []).length, rings);
    assert(!path.includes('NaN'));
    assert(!path.includes('Infinity'));
  }
  assert(insetPath(source.features.find(f => !f.properties.name)!).length > 0);
});
