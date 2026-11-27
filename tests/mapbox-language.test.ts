import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapboxGlobalCamera } from '../src/mapbox-camera.js';
import { applyMapboxLanguage } from '../src/mapbox-language';

test('Mapbox language selection updates the map language', () => {
  const languages: string[] = [];
  const map = { setLanguage: (language: string) => languages.push(language) };

  applyMapboxLanguage(map, 'en');
  applyMapboxLanguage(map, 'zh-Hans');

  assert.deepEqual(languages, ['en', 'zh-Hans']);
});

test('Mapbox home camera targets the deployed global view', () => {
  assert.equal(mapboxGlobalCamera.zoom, 1.7);
  assert.equal(mapboxGlobalCamera.pitch, 0);
  assert.deepEqual(mapboxGlobalCamera.center, [105, 25]);
});
