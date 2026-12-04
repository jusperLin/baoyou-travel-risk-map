import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet } from '../functions/api/[[path]].js';

function get(path: string, env: Record<string, string | undefined> = {}) {
  return onRequestGet({ request: new Request(`https://demo.example/api/${path}`), env });
}

test('Cloudflare Pages demo metadata and summaries use only synthetic data', async () => {
  const meta = await (await get('v1/meta?clientDate=2026-11-16')).json() as { mode: string; source?: string; provinces: unknown[]; latestDate: string };
  assert.equal(meta.mode, 'demo');
  assert.equal(meta.provinces.length, 34);
  assert.equal('source' in meta, false);

  const start = new Date(Date.parse(`${meta.latestDate}T12:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);
  const summary = await (await get(`v1/risk/summary?start=${start}&end=${meta.latestDate}&metric=count&clientDate=2026-11-16`)).json() as { source: string; totalCount: number };
  assert.match(summary.source, /虚拟/);
  assert.ok(summary.totalCount > 0);
});

test('Cloudflare Pages exposes only the published consular snapshot and display excerpts', async () => {
  const response = await get('v1/notices/consular-safety');
  const feed = await response.json() as { items: { sourceId: string; content: string; displayDecision: string; displayReason?: string }[]; publishedCount: number; sourceCount: number; lastSuccessAt: string | null };
  assert.equal(response.status, 200);
  assert.ok(feed.items.length >= 0);
  assert.equal(feed.items.length, feed.publishedCount);
  assert.equal(feed.sourceCount, 48);
  for (const item of feed.items) {
    assert.ok(['active', 'active_source_confirmed'].includes(item.displayDecision));
    assert.ok(Array.from(item.content).length <= 120);
    assert.equal('displayReason' in item, false);
  }
});

test('Cloudflare Pages reads the current consular snapshot from R2 and keeps the bundled snapshot on read failure', async () => {
  const current = {
    sourceUrl: 'https://cs.mfa.gov.cn/aqtx/', sourceUrls: [],
    items: [{ sourceId: 'live:test', title: '最新提醒', publishedAt: '2026-12-03T00:00:00+08:00', content: '当前快照', sourceUrl: 'https://example.com/a', contentHash: 'a'.repeat(64), fetchedAt: '2026-12-03T00:00:00.000Z' }],
    publishedCount: 1, reviewCount: 0, sourceCount: 48, stale: false, lastAttemptAt: null, lastSuccessAt: '2026-12-03T00:00:00.000Z', lastError: null,
  };
  const response = await onRequestGet({
    request: new Request('https://demo.example/api/v1/notices/consular-safety'),
    env: { CONSULAR_PUBLIC_SNAPSHOT: { get: async key => {
      assert.equal(key, 'consular/current.json');
      return { json: async () => current };
    } } },
  });
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { items: { sourceId: string }[] }).items[0].sourceId, 'live:test');

  const stale = await onRequestGet({
    request: new Request('https://demo.example/api/v1/notices/consular-safety'),
    env: { CONSULAR_PUBLIC_SNAPSHOT: { get: async () => ({ json: async () => ({ ...current, lastSuccessAt: '2026-12-01T00:00:00.000Z' }) }) } },
  });
  assert.equal((await stale.json() as { stale: boolean }).stale, true);

  const fallback = await onRequestGet({
    request: new Request('https://demo.example/api/v1/notices/consular-safety'),
    env: { CONSULAR_PUBLIC_SNAPSHOT: { get: async () => { throw new Error('R2 unavailable'); } } },
  });
  const fallbackFeed = await fallback.json() as { stale: boolean; lastError: string | null };
  assert.equal(fallback.status, 200);
  assert.equal(fallbackFeed.stale, true);
  assert.match(fallbackFeed.lastError || '', /上一版快照/);
});

test('Cloudflare Pages rejects malformed filters and does not require secrets for demo APIs', async () => {
  const invalid = await get('v1/risk/summary?start=bad&end=bad');
  assert.equal(invalid.status, 400);

  const weather = await get('v1/weather?city=330100&clientDate=2026-11-16');
  assert.equal(weather.status, 200);
  assert.match((await weather.json() as { source: string }).source, /虚拟/);

  const unknown = await get('v1/geocode?q=Tokyo');
  assert.equal(unknown.status, 503);
});

test('Cloudflare Pages live claims mode proxies formal API metadata, filters, details and fails closed', async () => {
  const missing = await get('v1/meta?clientDate=2026-11-25', { CLAIMS_PUBLIC_API_MODE: 'live' });
  assert.equal(missing.status, 503);
  assert.equal((await missing.json() as { mode?: string }).mode, undefined);

  const originalFetch = globalThis.fetch;
  const requested: { url: string; authorization: string | null }[] = [];
  globalThis.fetch = async (input, init) => {
    requested.push({ url: String(input), authorization: new Headers(init?.headers).get('authorization') });
    if (String(input).endsWith('/meta')) return Response.json({
      provinces: [{ adcode: '330000', name: '浙江省', provinceCode: '330000', parentCode: '100000', level: 'province', center: [120, 29], direct: false, source_id: 'must-not-leak' }],
      cities: [], districts: [], claimTypes: ['身故'], today: '2026-11-25', latestDate: '2026-11-24', mode: 'commercial',
      features: { claimsDetails: true, weather: true, amountMetric: false },
      dataInfo: { version: 'batch-1', importedAt: '2026-11-25T00:00:00Z', earliestDate: '2026-01-01', dateBasis: 'closed', amountBasis: 'source-unconfirmed' },
      coverage: { sourceIds: ['must-not-leak'] }, private_source_id: 'must-not-leak',
    });
    if (String(input).includes('/claims?')) return Response.json({
      items: [{ id: 'LIVE-1', type: '身故', occurredOn: '2026-01-12', provinceCode: '330000', caseNarrative: 'must-not-leak', sourceId: 'must-not-leak', closedWindowStart: 'must-not-leak' }],
      total: 1, page: 1, pageSize: 8, updatedAt: '2026-11-25T00:00:00Z', internalCount: 1,
    });
    return Response.json({ regions: [{ adcode: '330000', name: '浙江省', provinceCode: '330000', parentCode: '100000', level: 'province', center: [120, 29], count: 12, paidFen: 100, sourceId: 'must-not-leak' }],
      totalCount: 12, updatedAt: '2026-11-25T00:00:00Z', source: 'published claims summary', start: '2026-01-01', end: '2026-11-24', type: 'all', sourceId: 'must-not-leak' });
  };
  const env = {
    CLAIMS_PUBLIC_API_MODE: 'live',
    CLAIMS_PUBLIC_API_URL: 'https://claims-api.example.com',
    CLAIMS_PUBLIC_API_TOKEN: 'pages-service-token-32-char-minimum-token',
    QWEATHER_API_HOST: 'pages-test.qweatherapi.com',
    QWEATHER_API_KEY: 'pages-weather-test-secret',
  };
  try {
    const meta = await get('v1/meta?clientDate=2026-11-25', env);
    assert.equal(meta.status, 200);
    assert.equal(requested[0].url, 'https://claims-api.example.com/api/v1/public/meta');
    assert.equal(requested[0].authorization, 'Bearer pages-service-token-32-char-minimum-token');
    const publicMeta = await meta.json() as Record<string, unknown>;
    assert.equal(publicMeta.mode, 'commercial');
    assert.equal('coverage' in publicMeta, false);
    assert.equal('private_source_id' in publicMeta, false);
    assert.deepEqual(publicMeta.features, { claimsDetails: true, weather: true, amountMetric: false });
    assert.equal((await get('v1/meta?unexpected=1', env)).status, 400);

    const summary = await get('v1/risk/summary?start=2026-01-01&end=2026-11-24&type=all&metric=count&clientDate=2026-11-25', env);
    assert.equal(summary.status, 200);
    assert.equal(requested[1].url, 'https://claims-api.example.com/api/v1/public/risk/summary?start=2026-01-01&end=2026-11-24&type=all&metric=count&page=1&pageSize=8');
    assert.equal(JSON.stringify(await summary.json()).includes('must-not-leak'), false);
    const filtered = await get('v1/risk/summary?start=2026-01-01&end=2026-11-24&province=330000&city=330100&type=身故', env);
    assert.equal(filtered.status, 200);
    assert.equal(requested[2].url, 'https://claims-api.example.com/api/v1/public/risk/summary?start=2026-01-01&end=2026-11-24&type=%E8%BA%AB%E6%95%85&province=330000&city=330100&metric=amount&page=1&pageSize=8');
    const claims = await get('v1/risk/claims?start=2026-01-01&end=2026-11-24&district=330106&type=身故&page=2&pageSize=10', env);
    assert.equal(claims.status, 200);
    assert.equal(requested[3].url, 'https://claims-api.example.com/api/v1/public/risk/claims?start=2026-01-01&end=2026-11-24&type=%E8%BA%AB%E6%95%85&district=330106&metric=amount&page=2&pageSize=10');
    const publicClaims = await claims.json() as { items: Record<string, unknown>[] };
    assert.equal(publicClaims.items.length, 1);
    assert.equal('caseNarrative' in publicClaims.items[0], false);
    assert.equal('sourceId' in publicClaims.items[0], false);
    assert.equal('closedWindowStart' in publicClaims.items[0], false);
    assert.equal((await get('v1/risk/claims?start=bad&end=bad', env)).status, 400);
    assert.equal(requested.length, 4);
  } finally { globalThis.fetch = originalFetch; }
});
test('Cloudflare Pages test snapshot serves public summaries and structured case records', async () => {
  const env = { CLAIMS_PUBLIC_API_MODE: 'test-snapshot' };
  const metaResponse = await get('v1/meta?clientDate=2026-11-25', env);
  assert.equal(metaResponse.status, 200);
  const meta = await metaResponse.json() as { mode: string; publicTestData?: boolean; latestDate: string; features: { claimsDetails: boolean; weather: boolean }; dataInfo: { earliestDate: string; amountBasis: string; dateBasis: string } };
  assert.equal(meta.mode, 'commercial');
  assert.equal(meta.publicTestData, true);
  assert.equal(meta.features.claimsDetails, true);
  assert.equal(meta.features.weather, true);
  assert.equal(meta.dataInfo.earliestDate, '2020-01-01');
  assert.equal(meta.latestDate, '2025-12-31');
  assert.equal(meta.dataInfo.dateBasis, 'closed');
  assert.equal(meta.dataInfo.amountBasis, 'claim-money');

  const response = await get(`v1/risk/summary?start=${meta.dataInfo.earliestDate}&end=${meta.latestDate}&type=all&metric=count`, env);
  assert.equal(response.status, 200);
  const summary = await response.json() as { totalCount: number; totalPaidFen: number; regions: { count: number }[]; unallocatedCount: number; source: string };
  assert.equal(summary.totalCount, 60);
  assert.equal(summary.regions.reduce((total, region) => total + region.count, 0) + summary.unallocatedCount, 60);
  assert.equal(summary.totalPaidFen, 164036245);
  assert.match(summary.source, /测试批次/);

  const slicedSummary = await get(`v1/risk/summary?start=${meta.dataInfo.earliestDate}&end=${meta.latestDate}&type=all&metric=count&province=330000`, env);
  assert.equal(slicedSummary.status, 200);
  const localWindowSummary = await get('v1/risk/summary?start=2020-01-01&end=2025-12-31&type=all&metric=count&province=140000', env);
  assert.equal(localWindowSummary.status, 200);
  const localWindowSummaryPayload = await localWindowSummary.json() as { totalCount: number; totalPaidFen: number; regions: { adcode: string; count: number; paidFen: number }[] };
  assert.equal(localWindowSummaryPayload.totalCount, 2);
  assert.equal(localWindowSummaryPayload.totalPaidFen, 256542);
  assert.deepEqual(localWindowSummaryPayload.regions.find(region => region.adcode === '140100'), {
    adcode: '140100', name: '太原市', provinceCode: '140000', parentCode: '140000', cityCode: '140100',
    level: 'city', center: [112.549248, 37.857014], count: 1, paidFen: 243242,
  });
  const detailResponse = await get(`v1/risk/claims?start=${meta.dataInfo.earliestDate}&end=${meta.latestDate}&type=all&page=1&pageSize=8`, env);
  assert.equal(detailResponse.status, 200);
  const details = await detailResponse.json() as { total: number; items: Record<string, unknown>[] };
  assert(details.total > 0 && details.total < 60);
  assert.equal(details.items.length, Math.min(8, details.total));
  assert(details.items.every(item => /^\d{4}-\d{2}-\d{2}$/.test(String(item.occurredOn))));
  assert.match(String(details.items[0].id), /^PUBLIC-\d{4}$/);
  for (const item of details.items) {
    assert.equal('caseNarrative' in item, false);
    assert.equal('sourceId' in item, false);
    assert.equal('sourceRow' in item, false);
    assert.equal('closedOn' in item, false);
    assert.equal('closedWindowStart' in item, false);
    assert.equal('closedWindowEndExclusive' in item, false);
  }
  const filteredDetails = await get(`v1/risk/claims?start=${meta.dataInfo.earliestDate}&end=${meta.latestDate}&type=all&page=1&pageSize=8&province=330000`, env);
  assert.equal(filteredDetails.status, 200);
  const localWindowCityDetails = await get('v1/risk/claims?start=2020-01-01&end=2025-12-31&type=all&page=1&pageSize=8&province=140000&city=140100', env);
  assert.equal(localWindowCityDetails.status, 200);
  const localWindowCityPayload = await localWindowCityDetails.json() as { total: number; totalPaidFen: number; items: Record<string, unknown>[] };
  assert.equal(localWindowCityPayload.total, 1);
  assert.equal(localWindowCityPayload.totalPaidFen, 243242);
  assert.equal('closedWindowStart' in localWindowCityPayload.items[0], false);
  assert.equal('closedWindowEndExclusive' in localWindowCityPayload.items[0], false);
  assert.equal((await get(`v1/risk/claims?start=${meta.dataInfo.earliestDate}&end=${meta.latestDate}&unknownFilter=1`, env)).status, 400);
  assert.equal((await get('v1/weather?city=330100', env)).status, 200);
});

test('Cloudflare Pages uses QWeather for city forecasts when server secrets are configured', async () => {
  const originalFetch = globalThis.fetch;
  const requested: { url: string; key: string | null }[] = [];
  globalThis.fetch = async (input, init) => {
    requested.push({ url: String(input), key: new Headers(init?.headers).get('X-QW-Api-Key') });
    return Response.json({ days: [{
      forecastStartTime: '2026-11-16T00:00:00+08:00', forecastEndTime: '2026-11-17T00:00:00+08:00',
      temperatureMax: { value: 22 }, temperatureMin: { value: 12 },
      daytime: { condition: { text: '晴', code: '100' }, wind: { scale: 2 } },
    }] });
  };
  try {
    const response = await onRequestGet({
      request: new Request('https://demo.example/api/v1/weather?city=330100'),
      env: { QWEATHER_API_HOST: 'pages-city-test.qweatherapi.com', QWEATHER_API_KEY: 'city-test-secret' },
    });
    const weather = await response.json() as { source: string; days: { condition: string }[] };
    assert.equal(response.status, 200);
    assert.match(weather.source, /和风天气/);
    assert.equal(weather.days[0].condition, '晴');
    assert.equal(requested.length, 1);
    assert.match(requested[0].url, /weather\/v1\/daily/);
    assert.equal(requested[0].key, 'city-test-secret');
    assert.equal(JSON.stringify(weather).includes('city-test-secret'), false);
  } finally { globalThis.fetch = originalFetch; }
});
test('Cloudflare Pages live weather requires its configured real provider', async () => {
  const response = await get('v1/weather?city=330100', { CLAIMS_PUBLIC_API_MODE: 'live' });
  assert.equal(response.status, 503);
  assert.match((await response.json() as { error: string }).error, /生产天气服务尚未配置/);
  assert.equal((await get('v1/weather?city=330100&source=demo', { CLAIMS_PUBLIC_API_MODE: 'live' })).status, 404);
  assert.equal((await get('v1/weather/national/forecast', { CLAIMS_PUBLIC_API_MODE: 'live' })).status, 503);
  assert.equal((await get('v1/weather/national/alerts', { CLAIMS_PUBLIC_API_MODE: 'live' })).status, 503);
});

test('Cloudflare Pages aggregates real national forecasts and alerts from QWeather', async () => {
  const originalFetch = globalThis.fetch;
  const requested: string[][] = [];
  globalThis.fetch = async input => {
    const url = String(input);
    const invocation = requested.at(-1);
    if (invocation) invocation.push(url);
    if (url.includes('/weatheralert/')) return Response.json({ alerts: [] });
    return Response.json({ days: [{
      forecastStartTime: '2026-11-16T00:00:00+08:00', forecastEndTime: '2026-11-17T00:00:00+08:00',
      temperatureMax: { value: 22 }, temperatureMin: { value: 12 },
      daytime: { condition: { text: '晴', code: '100' }, wind: { scale: 2 } },
    }] });
  };
  try {
    const env = { QWEATHER_API_HOST: 'pages-national-test.qweatherapi.com', QWEATHER_API_KEY: 'national-test-secret' };
    requested.push([]);
    const forecastResponse = await onRequestGet({ request: new Request('https://demo.example/api/v1/weather/national/forecast'), env });
    const forecast = await forecastResponse.json() as { source: string; monitoredRegions: number; days: string[]; failedRegions: string[] };
    assert.equal(forecastResponse.status, 200);
    assert.match(forecast.source, /和风天气/);
    assert.equal(forecast.monitoredRegions, 31);
    assert.deepEqual(forecast.days, ['2026-11-16']);
    assert.deepEqual(forecast.failedRegions, []);
    assert.equal(requested[0].length, 31);
    assert.ok(requested[0].every(url => url.includes('/weather/v1/daily/')));
    assert.equal(JSON.stringify(forecast).includes('national-test-secret'), false);

    requested.push([]);
    const alertsResponse = await onRequestGet({ request: new Request('https://demo.example/api/v1/weather/national/alerts'), env });
    const alerts = await alertsResponse.json() as { source: string; alerts: unknown[]; alertFailedRegions: string[] };
    assert.equal(alertsResponse.status, 200);
    assert.match(alerts.source, /和风天气/);
    assert.deepEqual(alerts.alerts, []);
    assert.deepEqual(alerts.alertFailedRegions, []);
    assert.equal(requested[1].length, 31);
    assert.ok(requested[1].every(url => url.includes('/weatheralert/v1/current/')));
    assert.equal(JSON.stringify(alerts).includes('national-test-secret'), false);

    assert.equal((await onRequestGet({ request: new Request('https://demo.example/api/v1/weather/national'), env })).status, 400);
  } finally { globalThis.fetch = originalFetch; }
});

test('Cloudflare Pages does not fall back to demo weather when QWeather fails', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 503 });
  try {
    const response = await onRequestGet({
      request: new Request('https://demo.example/api/v1/weather?city=330100'),
      env: { QWEATHER_API_HOST: 'pages-failure-test.qweatherapi.com', QWEATHER_API_KEY: 'failure-test-secret' },
    });
    assert.equal(response.status, 502);
    assert.match((await response.json() as { error: string }).error, /暂不可用/);
  } finally { globalThis.fetch = originalFetch; }
});

