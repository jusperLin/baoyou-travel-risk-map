import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMapboxLanguage } from '../src/mapbox-language';

test('Mapbox language selection updates Standard basemap labels', () => {
  const languages: string[] = [];
  const map = { setLanguage: (language: string) => languages.push(language) };

  applyMapboxLanguage(map, 'en');
  applyMapboxLanguage(map, 'zh-Hans');

  assert.deepEqual(languages, ['en', 'zh-Hans']);
});
