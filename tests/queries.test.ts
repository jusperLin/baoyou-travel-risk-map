import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { paginateClaims, querySchema, summarize, supportsClosedDateRange } from '../server/queries.js';
import { createApp } from '../server/app.js';
import { registry, createDemoSnapshot, createDemoWeather, today, offsetDate } from '../server/data.js';
import type { Snapshot } from '../shared/types.js';

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

function requestWithHost(port: number, path: string, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const requestStream = request({ hostname: '127.0.0.1', port, path, headers: { Host: host } }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode || 0));
    });
    requestStream.on('error', reject);
    requestStream.end();
  });
}

const fixture: Snapshot = { updatedAt: '2026-09-18T06:00:00+08:00', source: 'test', claims: [
  { id: 'DEMO-A', districtCode: '330106', type: '意外医疗', occurredOn: '2026-09-01', paidFen: 120001 },
  { id: 'DEMO-B', districtCode: '330106', type: '意外医疗', occurredOn: '2026-09-02', paidFen: 999900 },
  { id: 'DEMO-C', districtCode: '330106', type: '行程延误', occurredOn: '2026-09-02', paidFen: 80000 },
  { id: 'DEMO-D', districtCode: '110101', type: '意外医疗', occurredOn: '2026-09-02', paidFen: 30000 },
  { id: 'DEMO-E', districtCode: '330106', type: '意外医疗', occurredOn: '2026-08-31', paidFen: 50000 },
] };
const remotePilotSnapshot: Snapshot = {
  ...fixture,
  dataset: {
    mode: 'pilot', version: 'remote-pilot-test', importedAt: '2026-11-30T00:00:00.000Z',
    earliestDate: '2026-08-01', latestDate: '2026-09-18', dateBasis: 'reported',
    amountBasis: 'estimated-plus-actual', amountCurrency: 'CNY', amountUnit: '元',
    amountDefinition: '预估理赔金额 + 理赔金额', inputCount: 5, includedCount: 5,
    excludedCount: 0, excludedPaidFen: 0, sourcePaidFen: 1, registryVersion: 'test', issueCount: 0,
  },
};
const base = { start: '2026-09-01', end: '2026-09-17' };

test('amounts reconcile across national, province, city and district levels without counting outside dates', () => {
  const national = summarize(fixture, registry, querySchema.parse(base));
  assert.equal(national.totalPaidFen, 1229901);
  assert.equal(national.regions.reduce((sum, r) => sum + (r.paidFen ?? 0), 0), national.totalPaidFen);
  assert.equal(national.coveredDistricts, 2);
  const province = summarize(fixture, registry, querySchema.parse({ ...base, province: '330000' }));
  const city = summarize(fixture, registry, querySchema.parse({ ...base, province: '330000', city: '330100' }));
  assert.equal(province.totalPaidFen, national.regions.find(r => r.adcode === '330000')!.paidFen);
  assert.equal(city.totalPaidFen, province.regions.find(r => r.adcode === '330100')!.paidFen);
  assert.equal(city.regions.find(r => r.adcode === '330106')!.paidFen, 1199901);
});
test('district list respects type/date, sorts by numeric amount and paginates with stable order', () => {
  const query = querySchema.parse({ ...base, district: '330106', type: '意外医疗', pageSize: 1 });
  const first = paginateClaims(fixture, registry, query);
  const second = paginateClaims(fixture, registry, { ...query, page: 2 });
  assert.equal(first.total, 2); assert.equal(first.totalPaidFen, 1119901);
  assert.equal(first.items[0].id, 'DEMO-B'); assert.equal(second.items[0].id, 'DEMO-A');
  assert.deepEqual(Object.keys(first.items[0]).sort(), ['districtCode', 'id', 'occurredOn', 'paidFen', 'type']);
});
test('closed-date batches never substitute incident time and retain undated rows only in the full batch range', () => {
  const snapshot: Snapshot = {
    ...fixture,
    claims: [
      { id: 'CLOSED-IN', districtCode: '330106', type: '意外医疗', occurredOn: '2026-01-01', closedOn: '2026-09-03', paidFen: 500 },
      { id: 'CLOSED-OUT', districtCode: '330106', type: '意外医疗', occurredOn: '2026-09-03', closedOn: '2026-08-31', paidFen: 700 },
      { id: 'NO-CLOSE-DATE', districtCode: '330106', type: '意外医疗', occurredOn: '2026-09-03', paidFen: 900 },
    ],
    dataset: {
      mode: 'pilot', version: 'closed-test', importedAt: '2026-09-04T00:00:00Z', earliestDate: '2026-09-01', latestDate: '2026-09-30',
      dateBasis: 'closed', amountBasis: 'claim-money', amountCurrency: 'CNY', amountUnit: '元', amountDefinition: 'ClaimMoney',
      inputCount: 3, includedCount: 3, excludedCount: 0, excludedPaidFen: 0, sourcePaidFen: 2100, registryVersion: 'test', issueCount: 0,
    },
  };
  const result = summarize(snapshot, registry, querySchema.parse({ start: '2026-09-01', end: '2026-09-30' }));
  assert.equal(result.totalCount, 2);
  assert.equal(result.totalPaidFen, 1400);
  const narrowed = summarize(snapshot, registry, querySchema.parse({ start: '2026-09-03', end: '2026-09-03' }));
  assert.equal(narrowed.totalCount, 1);
  assert.equal(narrowed.totalPaidFen, 500);
});
test('closed-window batches support full and preset summaries while limiting case details to one year', () => {
  const snapshot: Snapshot = {
    ...fixture,
    claims: [
      { id: 'OLD', districtCode: '330106', type: '意外医疗', paidFen: 100, closedWindowStart: '2024-01-01', closedWindowEndExclusive: '2025-11-23' },
      { id: 'YEAR', districtCode: '330106', type: '意外医疗', paidFen: 200, closedWindowStart: '2025-11-23', closedWindowEndExclusive: '2026-05-27' },
      { id: '180', districtCode: '330106', type: '意外医疗', paidFen: 300, closedWindowStart: '2026-05-27', closedWindowEndExclusive: '2026-08-25' },
      { id: '90', districtCode: '330106', type: '意外医疗', paidFen: 400, closedWindowStart: '2026-08-25', closedWindowEndExclusive: '2026-10-24' },
      { id: '30', districtCode: '330106', type: '意外医疗', paidFen: 500, closedWindowStart: '2026-10-24', closedWindowEndExclusive: '2026-11-16' },
      { id: '7', districtCode: '330106', type: '意外医疗', paidFen: 600, closedWindowStart: '2026-11-16', closedWindowEndExclusive: '2026-11-23' },
    ],
    dataset: {
      mode: 'pilot', version: 'closed-window-test', importedAt: '2026-11-23T00:00:00Z', earliestDate: '2024-01-01', latestDate: '2026-11-22',
      dateBasis: 'closed', amountBasis: 'claim-money', amountCurrency: 'CNY', amountUnit: '元', amountDefinition: 'ClaimMoney',
      inputCount: 6, includedCount: 6, excludedCount: 0, excludedPaidFen: 0, sourcePaidFen: 2100, registryVersion: 'test', issueCount: 0,
    },
  };
  const all = querySchema.parse({ start: '2024-01-01', end: '2026-11-22' });
  assert.equal(supportsClosedDateRange(snapshot, all), true);
  assert.equal(summarize(snapshot, registry, all).totalCount, 6);
  assert.equal(summarize(snapshot, registry, querySchema.parse({ start: '2026-10-24', end: '2026-11-22' })).totalCount, 2);
  assert.equal(summarize(snapshot, registry, querySchema.parse({ start: '2026-11-16', end: '2026-11-22' })).totalCount, 1);
  assert.equal(supportsClosedDateRange(snapshot, querySchema.parse({ start: '2026-10-25', end: '2026-11-22' })), false);

  const details = paginateClaims(snapshot, registry, all);
  assert.equal(details.total, 5);
  assert(!details.items.some(claim => claim.id === 'OLD'));
  assert(!('closedWindowStart' in details.items[0]));
});
test('summary cards follow claim type, count denials and do not invent an exposure rate', () => {
  const snapshot: Snapshot = { ...fixture, claims: [
    ...fixture.claims,
    { id: 'DEMO-DEATH', districtCode: '330106', type: '身故', occurredOn: '2026-09-03', paidFen: 0, decision: 'denied' },
  ] };
  const summary = summarize(snapshot, registry, querySchema.parse({ ...base, type: '身故', province: '330000' }));
  assert.equal(summary.totalCount, 1);
  assert.equal(summary.totalDeniedCount, 1);
  assert.equal(summary.totalExposure, 0);
  assert.equal(summary.accidentRate, null);
  assert.equal(summary.type, '身故');
  assert.equal(summary.regions.find(region => region.adcode === '330100')?.deniedCount, 1);
});
test('municipalities retain city-only and district-located claims in a single whole-city aggregate', () => {
  const snapshot: Snapshot = { ...fixture, claims: [...fixture.claims,
    { id: 'BEIJING', provinceCode: '110000', type: '意外医疗', occurredOn: '2026-09-02', paidFen: 20000 },
    { id: 'CHONGQING', provinceCode: '500000', type: '意外医疗', occurredOn: '2026-09-02', paidFen: 40000 },
    { id: 'DEZHOU', provinceCode: '370000', cityCode: '371400', type: '意外医疗', occurredOn: '2026-09-02', paidFen: 50000 },
  ] };
  for (const [province, count, amount] of [['110000', 2, 50000], ['500000', 1, 40000]] as const) {
    const summary = summarize(snapshot, registry, querySchema.parse({ ...base, province }));
    assert.equal(summary.regions.length, 1);
    assert.equal(summary.regions[0].adcode, province);
    assert.equal(summary.regions[0].count, count);
    assert.equal(summary.regions[0].paidFen, amount);
    assert.equal(summary.unallocatedCount, 0);
    assert.equal(paginateClaims(snapshot, registry, querySchema.parse({ ...base, province, unallocated: '1' })).total, 0);
  }
  const shandong = summarize(snapshot, registry, querySchema.parse({ ...base, province: '370000' }));
  assert.equal(shandong.regions.find(region => region.adcode === '371400')?.paidFen, 50000);
  assert(shandong.regions.every(region => region.level === 'city'));
});
test('invalid dates, reversed ranges, unknown types and unbounded pages are rejected', () => {
  for (const patch of [{ start: '2026-02-30' }, { start: '2026-10-01' }, { type: 'X' }, { page: 0 }, { pageSize: 999 }, { district: '../secret' }]) {
    assert.equal(querySchema.safeParse({ ...base, ...patch }).success, false);
  }
});
test('no records is zero rather than fabricated statistics', () => {
  const empty = summarize(fixture, registry, querySchema.parse({ start: '2000-01-01', end: '2000-01-02' }));
  assert.equal(empty.totalCount, 0); assert.equal(empty.totalPaidFen, 0); assert(empty.regions.every(r => r.count === 0));
});
test('all generated claims map to real district identifiers and remain stable for the demo day', () => {
  const snapshot = createDemoSnapshot();
  const codes = new Set(registry.districts.map(d => d.adcode));
  assert(snapshot.claims.length > 1000);
  assert(snapshot.claims.every(c => codes.has(c.districtCode || '') && c.id.startsWith('DEMO-') && Number.isSafeInteger(c.paidFen)));
  assert.deepEqual(snapshot, createDemoSnapshot());
});
test('weather forecast is seven consecutive days, has a named mock source and independent warning validity', () => {
  const weather = createDemoWeather('330100');
  assert.equal(weather.days.length, 7); assert.match(weather.source, /虚拟/);
  assert.deepEqual(weather.days.map(d => d.date), Array.from({ length: 7 }, (_, i) => offsetDate(today, i)));
  assert(weather.warnings.every(w => w.cityCode === '330100' && w.expiresAt > w.issuedAt));
  assert(weather.days.every(d => d.max >= d.min));
});
test('demo refuses production launch outside an explicitly enabled preview; does not pretend to authenticate', async () => {
  const original = {
    nodeEnv: process.env.NODE_ENV,
    appMode: process.env.APP_MODE,
    vercel: process.env.VERCEL,
    vercelEnv: process.env.VERCEL_ENV,
    showcaseDemoEnabled: process.env.SHOWCASE_DEMO_ENABLED,
  };
  process.env.NODE_ENV = 'production';
  process.env.APP_MODE = 'demo';
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.SHOWCASE_DEMO_ENABLED;
  try { assert.throws(() => createApp(), /Demo-only/); } finally {
    restoreEnv('NODE_ENV', original.nodeEnv);
    restoreEnv('APP_MODE', original.appMode);
    restoreEnv('VERCEL', original.vercel);
    restoreEnv('VERCEL_ENV', original.vercelEnv);
    restoreEnv('SHOWCASE_DEMO_ENABLED', original.showcaseDemoEnabled);
  }
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  const server = createApp().listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.on('listening', resolve));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}/api/v1`;
    const metaResponse = await fetch(`${baseUrl}/meta`);
    assert.equal(metaResponse.status, 200);
    assert.equal((await metaResponse.json()).mode, 'demo');
    const session = await (await fetch(`${baseUrl}/session`)).json();
    assert.equal(session.authenticated, false); assert.equal(session.mode, 'demo');
    const summaryResponse = await fetch(`${baseUrl}/risk/summary?start=${offsetDate(today, -30)}&end=${today}`);
    assert.equal(summaryResponse.status, 200);
    assert((await summaryResponse.json()).regions.length > 0);
    const cityClaims = await fetch(`${baseUrl}/risk/claims?start=${offsetDate(today, -30)}&end=${today}&city=330100&page=1&pageSize=8`);
    assert.equal(cityClaims.status, 200);
    assert((await cityClaims.json()).total > 0);
    const provinceClaims = await fetch(`${baseUrl}/risk/claims?start=${offsetDate(today, -30)}&end=${today}&province=330000`);
    assert.equal(provinceClaims.status, 200); assert((await provinceClaims.json()).total > 0);
    const invalid = await fetch(`${baseUrl}/risk/claims?start=2026-09-01&end=2026-09-17&district=000000`);
    assert.equal(invalid.status, 400); assert.equal(invalid.headers.get('cache-control'), 'no-store');
    const mismatch = await fetch(`${baseUrl}/risk/claims?start=2026-09-01&end=2026-09-17&province=110000&district=330106`);
    assert.equal(mismatch.status, 400);
    const allWarnings = createDemoWeather().warnings;
    for (const code of ['330000', '330100', '330106', '110000', '110101']) {
      const response = await fetch(`${baseUrl}/weather?city=${code}`);
      assert.equal(response.status, 200);
      const weather = await response.json();
      assert.equal(weather.cityCode, code);
      assert.equal(weather.days.length, 7);
      assert.deepEqual(weather.warnings, allWarnings.filter(w => [w.provinceCode, w.cityCode, w.districtCode].includes(code)));
    }
    assert.equal((await fetch(`${baseUrl}/weather?city=000000`)).status, 404);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    restoreEnv('NODE_ENV', originalNodeEnv);
  }
});

test('production demo API is allowed only for an explicitly enabled Vercel Preview deployment', () => {
  const original = {
    nodeEnv: process.env.NODE_ENV,
    appMode: process.env.APP_MODE,
    vercel: process.env.VERCEL,
    vercelEnv: process.env.VERCEL_ENV,
    showcaseDemoEnabled: process.env.SHOWCASE_DEMO_ENABLED,
  };
  try {
    process.env.NODE_ENV = 'production';
    process.env.APP_MODE = 'demo';
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'preview';
    process.env.SHOWCASE_DEMO_ENABLED = '1';
    assert.doesNotThrow(() => createApp());

    process.env.SHOWCASE_DEMO_ENABLED = '0';
    assert.throws(() => createApp(), /Demo-only/);
    process.env.SHOWCASE_DEMO_ENABLED = '1';
    process.env.VERCEL = '0';
    assert.throws(() => createApp(), /Demo-only/);
    process.env.VERCEL = '1';
    process.env.APP_MODE = 'pilot';
    assert.doesNotThrow(() => createApp());
    const pilotSnapshot: Snapshot = {
      ...createDemoSnapshot(),
      dataset: {
        mode: 'pilot', version: 'test', importedAt: '2026-11-04T00:00:00.000Z',
        earliestDate: '2026-01-01', latestDate: '2026-08-31', dateBasis: 'reported',
        amountBasis: 'estimated-plus-actual', amountCurrency: 'CNY', amountUnit: '元',
        amountDefinition: '预估理赔金额 + 理赔金额', inputCount: 1, includedCount: 1,
        excludedCount: 0, excludedPaidFen: 0, sourcePaidFen: 1, registryVersion: 'test', issueCount: 0,
      },
    };
    assert.doesNotThrow(() => createApp({ snapshot: pilotSnapshot }));
    process.env.APP_MODE = 'demo';
    process.env.VERCEL_ENV = 'production';
    assert.throws(() => createApp(), /Demo-only/);
    process.env.APP_MODE = 'pilot';
    assert.throws(() => createApp({ snapshot: pilotSnapshot }), /Demo-only/);
  } finally {
    restoreEnv('NODE_ENV', original.nodeEnv);
    restoreEnv('APP_MODE', original.appMode);
    restoreEnv('VERCEL', original.vercel);
    restoreEnv('VERCEL_ENV', original.vercelEnv);
    restoreEnv('SHOWCASE_DEMO_ENABLED', original.showcaseDemoEnabled);
  }
});

test('remote pilot access stays blocked unless explicitly enabled', async () => {
  const original = { nodeEnv: process.env.NODE_ENV, appMode: process.env.APP_MODE, allowRemote: process.env.PILOT_ALLOW_REMOTE };
  process.env.NODE_ENV = 'test';
  process.env.APP_MODE = 'pilot';
  delete process.env.PILOT_ALLOW_REMOTE;
  const server = createApp({ snapshot: remotePilotSnapshot }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const port = (server.address() as { port: number }).port;
    assert.equal(await requestWithHost(port, '/api/health', 'claims.example.internal'), 403);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    restoreEnv('NODE_ENV', original.nodeEnv);
    restoreEnv('APP_MODE', original.appMode);
    restoreEnv('PILOT_ALLOW_REMOTE', original.allowRemote);
  }
});

test('production pilot can serve a remote host only with explicit opt-in', async () => {
  const original = { nodeEnv: process.env.NODE_ENV, appMode: process.env.APP_MODE, allowRemote: process.env.PILOT_ALLOW_REMOTE };
  process.env.NODE_ENV = 'production';
  process.env.APP_MODE = 'pilot';
  process.env.PILOT_ALLOW_REMOTE = 'true';
  const server = createApp({ snapshot: remotePilotSnapshot }).listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const port = (server.address() as { port: number }).port;
    assert.equal(await requestWithHost(port, '/api/health', 'claims.example.internal'), 200);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    restoreEnv('NODE_ENV', original.nodeEnv);
    restoreEnv('APP_MODE', original.appMode);
    restoreEnv('PILOT_ALLOW_REMOTE', original.allowRemote);
  }
});

test('pilot API stays available without a released baseline and never serves demo claims', async () => {
  const original = { nodeEnv: process.env.NODE_ENV, appMode: process.env.APP_MODE };
  process.env.NODE_ENV = 'test';
  process.env.APP_MODE = 'pilot';
  const server = createApp().listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.on('listening', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).data, 'awaiting-reviewed-baseline');
    for (const path of ['/v1/meta', '/v1/risk/summary', '/v1/risk/claims']) {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.status, 503);
      assert.match((await response.json()).error, /尚无已审核并激活的理赔基线/);
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    restoreEnv('NODE_ENV', original.nodeEnv);
    restoreEnv('APP_MODE', original.appMode);
  }
});
