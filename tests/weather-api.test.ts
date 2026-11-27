import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { createDemoWeather } from '../server/data.js';
import type { NationalWeather, OfficialWeatherAlert } from '../shared/types.js';

const alertFixture = (severity: OfficialWeatherAlert['severity']): OfficialWeatherAlert => ({
  id: `fixture-${severity}`, senderName: '测试气象台', issuedTime: '2026-11-09T12:00:00Z', messageType: 'alert', supersedes: [],
  eventName: '暴雨', eventCode: 'rain', severity, colorCode: 'yellow', color: { red: 255, green: 190, blue: 0, alpha: 1 },
  effectiveTime: '2026-11-09T12:00:00Z', expireTime: '2026-11-10T12:00:00Z', headline: '测试预警', description: '测试内容。', points: [],
});

test('configured forecast provider serves destination forecasts through the existing weather route', async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  let providerCalls = 0;
  const nationalFixture: NationalWeather = { source: 'national fixture', issuedAt: '2026-11-09T12:00:00Z', fetchedAt: '2026-11-09T12:00:00Z', days: [], risks: [], alerts: [alertFixture('minor'), alertFixture('moderate')], monitoredRegions: 31, failedRegions: [], alertFailedRegions: [], stale: false };
  const app = createApp({ weatherForecast: async cityCode => {
    providerCalls++;
    return { ...createDemoWeather(cityCode), source: 'provider fixture', warnings: [] };
  }, nationalWeatherForecast: async () => nationalFixture });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.on('listening', resolve));
    const port = (server.address() as { port: number }).port;
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/weather?city=330100`);
    assert.equal(response.status, 200);
    const weather = await response.json() as { source: string; warnings: unknown[]; days: unknown[] };
    assert.equal(weather.source, 'provider fixture');
    assert.deepEqual(weather.warnings, []);
    assert.equal(weather.days.length, 7);

    const demoResponse = await fetch(`http://127.0.0.1:${port}/api/v1/weather?city=330100&source=demo`);
    assert.equal(demoResponse.status, 200);
    assert.notEqual((await demoResponse.json() as { source: string }).source, 'provider fixture');
    assert.equal(providerCalls, 1);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/v1/weather?city=330100&source=unknown`)).status, 400);
    const nationalResponse = await fetch(`http://127.0.0.1:${port}/api/v1/weather/national`);
    assert.equal(nationalResponse.status, 200);
    const national = await nationalResponse.json() as { monitoredRegions: number; risks: unknown[]; alerts: unknown[] };
    assert.equal(national.monitoredRegions, 31);
    assert.deepEqual(national.risks, []);
    assert.equal(national.alerts.length, 2);

    const filteredResponse = await fetch(`http://127.0.0.1:${port}/api/v1/weather/national?excludeSeverity=minor`);
    assert.equal(filteredResponse.status, 200);
    const filteredAlerts = (await filteredResponse.json() as typeof national).alerts;
    assert.equal(filteredAlerts.length, 1);
    assert.equal((filteredAlerts[0] as { severity: string }).severity, 'moderate');
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/v1/weather/national?excludeSeverity=moderate`)).status, 400);

    const forecastPartResponse = await fetch(`http://127.0.0.1:${port}/api/v1/weather/national/forecast`);
    assert.equal(forecastPartResponse.status, 200);
    const forecastPart = await forecastPartResponse.json() as { monitoredRegions: number; risks: unknown[]; alerts?: unknown[] };
    assert.equal(forecastPart.monitoredRegions, 31);
    assert.deepEqual(forecastPart.risks, []);
    assert.equal('alerts' in forecastPart, false);

    const alertPartResponse = await fetch(`http://127.0.0.1:${port}/api/v1/weather/national/alerts?excludeSeverity=minor`);
    assert.equal(alertPartResponse.status, 200);
    const alertPart = await alertPartResponse.json() as { alerts: { severity: string }[]; alertFailedRegions: string[]; risks?: unknown[] };
    assert.equal(alertPart.alerts.length, 1);
    assert.equal(alertPart.alerts[0].severity, 'moderate');
    assert.deepEqual(alertPart.alertFailedRegions, []);
    assert.equal('risks' in alertPart, false);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }
});
