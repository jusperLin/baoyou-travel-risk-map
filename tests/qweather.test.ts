import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQWeatherAlert, createQWeatherForecast } from '../server/qweather.js';
import { registry } from '../server/data.js';

test('QWeather forecast uses the private API host, server key, representative coordinate and v1 fields', async () => {
  const city = registry.cities.find(region => region.adcode === '330100')!;
  let requestUrl = '';
  let requestHeaders: HeadersInit | undefined;
  const provider = createQWeatherForecast({
    apiHost: 'example.qweatherapi.com', apiKey: 'test-secret', now: () => new Date('2026-11-09T00:00:00.000Z'),
    fetchImpl: async (input, init) => {
      requestUrl = String(input); requestHeaders = init?.headers;
      return Response.json({ metadata: { attributions: ['https://developer.qweather.com/attribution.html'] }, days: [{
        forecastStartTime: '2026-11-09T00:00:00+08:00', forecastEndTime: '2026-11-10T00:00:00+08:00',
        temperatureMax: { value: 24.7 }, temperatureMin: { value: 15.2 },
        daytime: { condition: { text: '雷阵雨', code: '302' }, wind: { scale: 3 } },
      }] });
    },
  })!;

  const weather = await provider(city.adcode);
  assert.equal(requestUrl, `https://example.qweatherapi.com/weather/v1/daily/${city.center[1].toFixed(2)}/${city.center[0].toFixed(2)}?days=7&localTime=true`);
  assert.equal(new Headers(requestHeaders).get('X-QW-Api-Key'), 'test-secret');
  assert.equal(requestUrl.includes('test-secret'), false);
  assert.equal(weather.days[0].date, '2026-11-09');
  assert.equal(weather.days[0].condition, '雷阵雨');
  assert.equal(weather.days[0].icon, 'storm');
  assert.equal(weather.days[0].min, 15);
  assert.equal(weather.days[0].max, 25);
  assert.deepEqual(weather.warnings, []);
  assert.deepEqual(weather.attributions, ['https://developer.qweather.com/attribution.html']);
  assert.equal(weather.forecastLocation?.startsWith('杭州市代表坐标附近'), true);
});

test('QWeather configuration must include a dedicated host and API key', () => {
  assert.throws(() => createQWeatherForecast({ apiHost: 'example.qweatherapi.com' }), /同时配置/);
  assert.throws(() => createQWeatherForecast({ apiHost: 'example.invalid', apiKey: 'test-secret' }), /专属 API Host/);
});

test('QWeather rejects unsuccessful and empty responses without returning demo data', async () => {
  const provider = createQWeatherForecast({ apiHost: 'example.qweatherapi.com', apiKey: 'test-secret', fetchImpl: async () => new Response(null, { status: 429 }) })!;
  await assert.rejects(provider('330100'), /返回 429/);
  const empty = createQWeatherForecast({ apiHost: 'example.qweatherapi.com', apiKey: 'test-secret', fetchImpl: async () => Response.json({ days: [] }) })!;
  await assert.rejects(empty('330100'), /未返回有效预报/);
});

test('QWeather serves the last still-valid forecast as stale when the next refresh fails', async () => {
  let current = new Date('2026-11-09T00:00:00.000Z');
  let fail = false;
  let calls = 0;
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = message => { warnings.push(String(message)); };
  const provider = createQWeatherForecast({
    apiHost: 'example.qweatherapi.com', apiKey: 'test-secret', now: () => current,
    fetchImpl: async () => {
      calls++;
      if (fail) return new Response(null, { status: 503 });
      return Response.json({ days: [{
        forecastStartTime: '2026-11-09T00:00:00+08:00', forecastEndTime: '2026-11-10T00:00:00+08:00',
        temperatureMax: { value: 24 }, temperatureMin: { value: 15 },
        daytime: { condition: { text: '多云', code: '101' }, wind: { scale: 3 } },
      }] });
    },
  })!;
  try {
    const first = await provider('330100');
    current = new Date('2026-11-09T01:00:00.000Z');
    fail = true;
    const stale = await provider('330100');

    assert.equal(stale.stale, true);
    assert.equal(stale.issuedAt, first.issuedAt);
    assert.deepEqual(stale.days, first.days);
    assert.equal(calls, 2);
    assert.deepEqual(JSON.parse(warnings[0]), {
      event: 'weather_refresh_failure', feed: 'city_forecast', cityCode: '330100', reusedCache: true,
      observedAt: '2026-11-09T01:00:00.000Z',
    });
    assert.equal(warnings[0].includes('test-secret'), false);
  } finally { console.warn = originalWarn; }
});

test('QWeather does not fall back to an expired cached forecast', async () => {
  let current = new Date('2026-11-09T00:00:00.000Z');
  let fail = false;
  const provider = createQWeatherForecast({
    apiHost: 'example.qweatherapi.com', apiKey: 'test-secret', now: () => current,
    fetchImpl: async () => {
      if (fail) return new Response(null, { status: 503 });
      return Response.json({ days: [{
        forecastStartTime: '2026-11-08T00:00:00+08:00', forecastEndTime: '2026-11-09T00:00:00+08:00',
        temperatureMax: { value: 24 }, temperatureMin: { value: 15 },
        daytime: { condition: { text: '多云', code: '101' }, wind: { scale: 3 } },
      }] });
    },
  })!;
  await provider('330100');
  current = new Date('2026-11-09T01:00:00.000Z');
  fail = true;
  await assert.rejects(provider('330100'), /返回 503/);
});

test('QWeather current alert adapter queries the coordinate and preserves official alert lifecycle fields', async () => {
  const city = registry.cities.find(region => region.adcode === '330100')!;
  let requestUrl = '';
  let requestHeaders: HeadersInit | undefined;
  const adapter = createQWeatherAlert({ apiHost: 'example.qweatherapi.com', apiKey: 'test-secret', fetchImpl: async (input, init) => {
    requestUrl = String(input); requestHeaders = init?.headers;
    return Response.json({ metadata: { attributions: ['https://developer.qweather.com/attribution.html'] }, alerts: [{
      id: 'alert-1', senderName: '杭州市气象台', issuedTime: '2026-11-09T08:00+08:00',
      messageType: { code: 'update', supersedes: ['alert-0'] }, eventType: { name: '暴雨', code: '1003' },
      severity: 'severe', color: { code: 'orange', red: 255, green: 128, blue: 0, alpha: 1 },
      effectiveTime: '2026-11-09T08:30+08:00', onsetTime: '2026-11-09T10:00+08:00', expireTime: '2026-11-10T08:00+08:00',
      headline: '暴雨预警', description: '局部有强降雨。', criteria: '官方标准', instruction: '做好防范。',
    }] });
  } })!;
  const result = await adapter(city.adcode);
  assert.equal(requestUrl, `https://example.qweatherapi.com/weatheralert/v1/current/${city.center[1].toFixed(2)}/${city.center[0].toFixed(2)}?localTime=true`);
  assert.equal(new Headers(requestHeaders).get('X-QW-Api-Key'), 'test-secret');
  assert.equal(result.alerts[0].messageType?.code, 'update');
  assert.deepEqual(result.alerts[0].messageType?.supersedes, ['alert-0']);
  assert.equal(result.alerts[0].severity, 'severe');
  assert.equal(result.alerts[0].color?.code, 'orange');
  assert.equal(result.alerts[0].effectiveTime, '2026-11-09T08:30+08:00');
  assert.deepEqual(result.attributions, ['https://developer.qweather.com/attribution.html']);
});
