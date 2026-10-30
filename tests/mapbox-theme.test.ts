import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMapboxLightTheme } from '../src/mapbox-theme';

test('Mapbox always uses the light Standard preset and fog palette', () => {
  const config: unknown[][] = [];
  const fog: unknown[] = [];
  const map = {
    setConfigProperty: (...args: unknown[]) => config.push(args),
    setFog: (value: unknown) => fog.push(value),
  };

  applyMapboxLightTheme(map);

  assert.deepEqual(config, [
    ['basemap', 'lightPreset', 'day'],
  ]);
  assert.deepEqual(fog, [
    { color: '#dcecf8', 'high-color': '#a9cde7', 'space-color': '#c7dff0', 'horizon-blend': .12, 'star-intensity': 0 },
  ]);
});
