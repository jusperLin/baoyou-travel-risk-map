import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMapboxColorScheme } from '../src/mapbox-theme';

test('Mapbox color schemes apply the matching Standard preset and fog palette', () => {
  const config: unknown[][] = [];
  const fog: unknown[] = [];
  const map = {
    setConfigProperty: (...args: unknown[]) => config.push(args),
    setFog: (value: unknown) => fog.push(value),
  };

  applyMapboxColorScheme(map, 'light');
  applyMapboxColorScheme(map, 'dark');

  assert.deepEqual(config, [
    ['basemap', 'lightPreset', 'day'],
    ['basemap', 'lightPreset', 'night'],
  ]);
  assert.deepEqual(fog, [
    { color: '#dcecf8', 'high-color': '#a9cde7', 'space-color': '#c7dff0', 'horizon-blend': .12, 'star-intensity': 0 },
    { color: '#101923', 'high-color': '#19334a', 'space-color': '#05070b', 'horizon-blend': .12, 'star-intensity': 0 },
  ]);
});
