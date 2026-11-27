import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { qWeatherIconPath } from '../src/weather-icons.js';

test('QWeather condition codes resolve to checked-in SVG assets', () => {
  const path = qWeatherIconPath('302');
  assert.equal(path, '/weather/qweather-icons/302.svg');
  assert.equal(existsSync(new URL('../public/weather/qweather-icons/302.svg', import.meta.url)), true);
  assert.equal(qWeatherIconPath(undefined), undefined);
  assert.equal(qWeatherIconPath('rain'), undefined);
});
