import assert from 'node:assert/strict';
import test from 'node:test';
import { createNationalWeatherForecast, nextAlertRefreshAt } from '../server/national-weather.js';
import { registry } from '../server/data.js';
import type { ForecastDay } from '../shared/types.js';
import type { QWeatherAlert } from '../server/qweather.js';

const fixedNow = new Date('2026-11-09T12:00:00+08:00');
const alert = (id: string, overrides: Partial<QWeatherAlert> = {}): QWeatherAlert => ({
  id, senderName: '某市气象台', issuedTime: '2026-11-09T08:00+08:00', messageType: { code: 'alert', supersedes: [] },
  eventType: { name: '暴雨', code: '1003' }, severity: 'severe',
  color: { code: 'orange', red: 255, green: 128, blue: 0, alpha: 1 },
  effectiveTime: '2026-11-09T08:00+08:00', onsetTime: '2026-11-09T10:00+08:00', expireTime: '2026-11-10T08:00+08:00',
  headline: '暴雨预警', description: '局部地区有强降雨。', criteria: '预警标准。', instruction: '做好防范。', ...overrides,
});

function forecast(code: string): ForecastDay[] {
  const day: ForecastDay = { date: '2026-11-09', condition: '多云', icon: 'cloud', min: 5, max: 25, wind: '3级', windScale: 3, conditionCode: '101' };
  if (code === '330100') return [{ ...day, condition: '大暴雨', icon: 'rain', min: 18, max: 38 }];
  if (code === '340100') return [{ ...day, min: 0, max: 34, wind: '6级', windScale: 6 }];
  if (code === '230100') return [{ ...day, min: -12, max: 20, wind: '8级', windScale: 8 }];
  if (code === '210100') return [{ ...day, condition: '小雨', icon: 'rain', max: 27, wind: '2级', windScale: 2 }];
  return [day];
}

test('national forecast applies absolute and relative thresholds without promoting ordinary rain', async () => {
  const service = createNationalWeatherForecast(async code => ({ days: forecast(code) }), async () => ({ alerts: [] }), () => fixedNow);
  const data = await service();
  assert.equal(data.monitoredRegions, 31);
  assert.ok(data.risks.some(risk => risk.regionCode === '330100' && risk.kind === 'rain' && risk.severity === 'extreme'));
  assert.ok(data.risks.some(risk => risk.regionCode === '330100' && risk.kind === 'heat' && risk.severity === 'extreme'));
  assert.ok(data.risks.some(risk => risk.regionCode === '340100' && risk.kind === 'heat' && risk.severity === 'focus'));
  assert.ok(data.risks.some(risk => risk.regionCode === '230100' && risk.kind === 'cold' && risk.severity === 'extreme'));
  assert.ok(data.risks.some(risk => risk.regionCode === '230100' && risk.kind === 'wind' && risk.severity === 'extreme'));
  assert.ok(data.risks.some(risk => risk.regionCode === '340100' && risk.kind === 'wind' && risk.severity === 'focus'));
  assert.ok(!data.risks.some(risk => risk.regionCode === '210100' && risk.kind === 'rain'));
});

test('official alerts filter lifecycle and validity, deduplicate matched points, and cache the national batch', async () => {
  let forecastCalls = 0, alertCalls = 0;
  const service = createNationalWeatherForecast(async code => { forecastCalls++; return { days: forecast(code), attributions: ['forecast-attribution'] }; }, async code => {
    alertCalls++;
    if (code === '650100') throw new Error('one alert point unavailable');
    if (code === '330100') return { alerts: [
      alert('active-update', { messageType: { code: 'update', supersedes: ['old-alert'] } }),
      alert('minor-alert', { severity: 'minor', expireTime: '2026-11-09T18:00+08:00' }),
      alert('old-alert'), alert('cancel-notice', { messageType: { code: 'cancel', supersedes: ['cancelled-alert'] } }),
      alert('cancelled-alert'), alert('expired', { expireTime: '2026-11-09T11:00+08:00' }),
      alert('future', { effectiveTime: '2026-11-10T08:00+08:00' }),
    ], attributions: ['alert-attribution'] };
    if (code === '340100') return { alerts: [alert('active-update', { messageType: { code: 'update', supersedes: ['old-alert'] } })] };
    return { alerts: [] };
  }, () => fixedNow);
  const data = await service();
  assert.equal(data.alerts.length, 2);
  assert.equal(data.alerts[0].id, 'active-update');
  assert.equal(data.alerts[1].id, 'minor-alert');
  assert.deepEqual(data.alerts[0].points.map(point => point.regionCode).sort(), ['330100', '340100']);
  assert.equal(data.alerts[0].severity, 'severe');
  assert.equal(data.alerts[0].colorCode, 'orange');
  assert.deepEqual(data.attributions, ['forecast-attribution', 'alert-attribution']);
  assert.equal(data.alertFailedRegions.length, 1);
  await service();
  assert.equal(forecastCalls, 31);
  assert.equal(alertCalls, 31);
});

test('seven-day forecasts refresh at Beijing midnight while official alerts follow the scheduled times', async () => {
  let current = new Date('2026-11-09T23:50:00+08:00');
  let forecastCalls = 0, alertCalls = 0;
  const service = createNationalWeatherForecast(async code => { forecastCalls++; return { days: forecast(code) }; }, async () => {
    alertCalls++; return { alerts: [] };
  }, () => current);

  await service();
  assert.equal(forecastCalls, 31);
  assert.equal(alertCalls, 31);

  current = new Date('2026-11-10T00:01:00+08:00');
  await service();
  assert.equal(forecastCalls, 62);
  assert.equal(alertCalls, 62);

  current = new Date('2026-11-10T00:31:00+08:00');
  await service();
  assert.equal(forecastCalls, 62);
  assert.equal(alertCalls, 62);
});

test('national weather keeps the last successful forecast and marks it stale after a total refresh failure', async () => {
  let current = new Date('2026-11-09T12:00:00+08:00');
  let failForecast = false;
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = message => { warnings.push(String(message)); };
  const service = createNationalWeatherForecast(async code => {
    if (failForecast) throw new Error('forecast provider unavailable');
    return { days: forecast(code) };
  }, async () => ({ alerts: [] }), () => current);

  try {
    const first = await service();
    current = new Date('2026-11-10T00:01:00+08:00');
    failForecast = true;
    const stale = await service();

    assert.equal(stale.stale, true);
    assert.equal(stale.monitoredRegions, 31);
    assert.equal(stale.failedRegions.length, 31);
    assert.equal(stale.fetchedAt, first.fetchedAt);
    assert.deepEqual(stale.days, first.days);
    assert.deepEqual(JSON.parse(warnings[0]), {
      event: 'weather_refresh_failure', feed: 'forecast', failedPoints: 31, reusedPoints: 31,
      observedAt: '2026-11-09T16:01:00.000Z',
    });
  } finally { console.warn = originalWarn; }
});

test('national weather merges successful refreshes with the last forecast for failed points', async () => {
  let current = new Date('2026-11-09T12:00:00+08:00');
  let failPoint: string | undefined;
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = message => { warnings.push(String(message)); };
  const service = createNationalWeatherForecast(async code => {
    if (code === failPoint) throw new Error('forecast point unavailable');
    return { days: forecast(code) };
  }, async () => ({ alerts: [] }), () => current);

  try {
    const first = await service();
    current = new Date('2026-11-10T00:01:00+08:00');
    failPoint = '230100';
    const partial = await service();

    assert.equal(partial.monitoredRegions, 31);
    assert.equal(partial.failedRegions.length, 1);
    assert.equal(partial.stale, true);
    assert.equal(partial.fetchedAt, first.fetchedAt);
    assert.deepEqual(JSON.parse(warnings[0]), {
      event: 'weather_refresh_failure', feed: 'forecast', failedPoints: 1, reusedPoints: 1,
      observedAt: '2026-11-09T16:01:00.000Z',
    });
  } finally { console.warn = originalWarn; }
});

test('official alert refresh boundaries follow Beijing time, including 24:00 as next-day midnight', () => {
  assert.equal(nextAlertRefreshAt(new Date('2026-11-09T05:59:00+08:00')).toISOString(), '2026-11-08T22:00:00.000Z');
  assert.equal(nextAlertRefreshAt(new Date('2026-11-09T06:00:00+08:00')).toISOString(), '2026-11-09T00:00:00.000Z');
  assert.equal(nextAlertRefreshAt(new Date('2026-11-09T20:01:00+08:00')).toISOString(), '2026-11-09T16:00:00.000Z');
  assert.equal(nextAlertRefreshAt(new Date('2026-11-09T23:59:00+08:00')).toISOString(), '2026-11-09T16:00:00.000Z');
});

test('national polling uses the 31 mainland province-level representative points', async () => {
  const seen = new Set<string>();
  const service = createNationalWeatherForecast(async code => { seen.add(code); return { days: forecast(code) }; }, async () => ({ alerts: [] }), () => fixedNow);
  await service();
  assert.equal(seen.size, 31);
  assert.ok(registry.provinces.filter(province => !['710000', '810000', '820000'].includes(province.adcode)).every(province =>
    seen.has(province.adcode) || registry.cities.some(city => city.provinceCode === province.adcode && seen.has(city.adcode))));
});
