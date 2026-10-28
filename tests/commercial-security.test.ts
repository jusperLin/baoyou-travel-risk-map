import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { protectCommercialSummary } from '../server/disclosure.js';
import { registry } from '../server/data.js';
import type { SessionVerifier } from '../server/session-verifier.js';
import type { Summary } from '../shared/types.js';
import { CommercialRepository } from '../server/commercial-repository.js';
import { querySchema } from '../server/queries.js';
import { stableIssueKey, unresolvedIssueIndexes, validateIssueResolution } from '../server/review-issues.js';

function summary(counts: number[], totalCount: number, unallocatedCount = 0): Summary {
  return {
    regions: registry.provinces.slice(0, counts.length).map((region, index) => ({ ...region, count: counts[index], paidFen: 100 + index })),
    totalCount, totalPaidFen: 1000, unallocatedCount, unallocatedPaidFen: 50, coveredDistricts: 0,
    totalDeniedCount: 0, totalExposure: 0, accidentRate: null, updatedAt: '2026-01-01T00:00:00Z',
    source: 'test', start: '2026-01-01', end: '2026-01-31', type: 'all',
  };
}

test('commercial disclosure suppresses small cells and complementary cells without returning amounts', () => {
  const protectedSummary = protectCommercialSummary(summary([3, 20, 35], 58), { amountMetric: true });
  assert.equal(protectedSummary.regions.find(region => region.count === null)?.suppressed, true);
  assert.equal(protectedSummary.disclosure?.suppressedRegionCount, 2);
  assert.equal(protectedSummary.totalCount, null);
  assert.equal(protectedSummary.totalPaidFen, undefined);
  assert(protectedSummary.regions.every(region => region.paidFen === undefined));

  const unallocated = protectCommercialSummary(summary([0, 20], 25, 5), { amountMetric: false });
  assert.equal(unallocated.unallocatedCount, null);
  assert.equal(unallocated.unallocatedPaidFen, undefined);
  assert.equal(unallocated.totalCount, null);
  assert.equal(unallocated.disclosure?.amounts, 'withheld');

  const hiddenScope = protectCommercialSummary(summary([12, 18], 30, 4), { amountMetric: false, scopeSuppressed: true });
  assert.equal(hiddenScope.totalCount, null);
  assert(hiddenScope.regions.every(region => region.count === null && region.suppressed));
  assert.equal(hiddenScope.unallocatedCount, null);
});

test('review issue keys stay attached to immutable issues and decisions can be revisited', () => {
  const issues = ['出险地点缺失，不能推定境内', '案件类型缺失'];
  const first = stableIssueKey('batch-a', 12, issues, 0);
  const second = stableIssueKey('batch-a', 12, issues, 1);
  assert.notEqual(first, second);
  assert.deepEqual(unresolvedIssueIndexes('batch-a', 12, issues, [{ issue_key: first, resolution: 'unresolved' }]), [0, 1]);
  assert.deepEqual(unresolvedIssueIndexes('batch-a', 12, issues, [
    { issue_key: first, resolution: 'unresolved' }, { issue_key: first, resolution: 'location' },
  ]), [1]);
  assert.notEqual(stableIssueKey('batch-a', 12, ['新问题', issues[1]], 0), first);
  assert.throws(() => validateIssueResolution(issues[0], 'type'), /不是案件类型问题/);
  assert.throws(() => validateIssueResolution(issues[1], 'location'), /不是地点问题/);
  assert.doesNotThrow(() => validateIssueResolution(issues[0], 'location'));
});

test('customer metadata omits precise dataset coverage while internal metadata retains it', async () => {
  const pool = { query: async () => ({ rows: [{ version: 'batch-1', imported_at: '2026-02-01T00:00:00Z', earliest_date: '2026-01-01', latest_date: '2026-01-31', amount_metric_approved: false, amount_metric_currency: null, amount_metric_unit: null, amount_metric_definition: null, included_count: '125', located_count: '115', unknown_location_count: '10', unknown_type_count: '0', issue_record_count: '10', location_coverage_rate: '0.92', unresolved_acknowledged: true }] }) };
  const repository = new CommercialRepository(pool as never, registry, '2026-02-01');
  const customer = await repository.getMeta('customer');
  assert.equal('coverage' in customer, false);
  const internal = await repository.getMeta('internal');
  assert.equal(internal.coverage?.includedCount, 125);
  assert.equal(internal.coverage?.locationCoverageRate, 0.92);
});

test('commercial repository rejects time, type and region slices before the aggregate query', async () => {
  let aggregateCalls = 0;
  const pool = { query: async (sql: string) => {
    if (sql.includes('claim_active_dataset')) return { rows: [{ version: 'batch-1', imported_at: '2026-02-01T00:00:00Z', earliest_date: '2026-01-01', latest_date: '2026-01-31', amount_metric_approved: false, amount_metric_currency: null, amount_metric_unit: null, amount_metric_definition: null, included_count: null, located_count: null, unknown_location_count: null, unknown_type_count: null, issue_record_count: null, location_coverage_rate: null, unresolved_acknowledged: null }] };
    if (sql.includes('claim_public_summary')) aggregateCalls++;
    return { rows: [] };
  } };
  const repository = new CommercialRepository(pool as never, registry, '2026-02-01');
  const fullWindow = { start: '2026-01-01', end: '2026-01-31' };
  await assert.rejects(repository.summarize(querySchema.parse({ ...fullWindow, start: '2026-01-02' })), /fixed open|全部数据期间/);
  await assert.rejects(repository.summarize(querySchema.parse({ ...fullWindow, type: '身故' })), /fixed open|全部案件类型/);
  await assert.rejects(repository.summarize(querySchema.parse({ ...fullWindow, province: '330000' })), /fixed open|全国省级汇总/);
  assert.equal(aggregateCalls, 0);
});

test('commercial API requires an internal verified session and disables detail and weather routes', async () => {
  const previousMode = process.env.APP_MODE, previousEnv = process.env.NODE_ENV;
  process.env.APP_MODE = 'commercial';
  process.env.NODE_ENV = 'production';
  const repository = {
    getMeta: async (audience?: 'internal' | 'customer') => ({ mode: 'commercial', features: { claimsDetails: false, weather: false, amountMetric: false }, provinces: [], cities: [], districts: [], claimTypes: [], latestDate: '2026-01-31', today: '2026-02-01', dataInfo: { version: 'v1', importedAt: '2026-02-01T00:00:00Z', earliestDate: '2026-01-01', dateBasis: 'reported', amountBasis: 'source-unconfirmed' }, ...(audience === 'customer' ? { coverage: { includedCount: null, locatedCount: null, unknownLocationCount: null, unknownTypeCount: null, unresolvedIssueRecords: null, locationCoverageRate: null, unresolvedAcknowledged: null } } : {}) }),
    summarize: async () => ({ ok: true }),
  };
  const app = createApp({ commercial: {
    repository: repository as never,
    audience: 'internal',
    verifySession: Object.assign(async (request: Parameters<SessionVerifier>[0]) => {
      if (request.get('cookie') === 'session=valid') return { authenticated: true as const, subject: 'employee-1', displayName: '内部用户', audience: 'internal' as const };
      if (request.get('cookie') === 'session=customer') return { authenticated: true as const, subject: 'customer-1', displayName: '客户用户', audience: 'customer' as const };
      if (request.get('cookie') === 'session=error') throw new Error('verifier unavailable');
      return null;
    }, { configured: true }),
  } });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
    assert.equal((await fetch(`${base}/meta`)).status, 401);
    assert.equal((await fetch(`${base}/risk/summary?start=2026-01-01&end=2026-01-31`)).status, 401);
    const anonymousSession = await fetch(`${base}/session`);
    assert.equal(anonymousSession.status, 200);
    assert.equal((await anonymousSession.json()).authenticated, false);
    assert.equal((await fetch(`${base}/meta`, { headers: { cookie: 'session=error' } })).status, 401);
    const cookie = { headers: { cookie: 'session=valid' } };
    const meta = await fetch(`${base}/meta`, cookie);
    assert.equal(meta.status, 200);
    assert.deepEqual((await meta.json()).features, { claimsDetails: false, weather: false, amountMetric: false });
    const customerMeta = await fetch(`${base}/meta`, { headers: { cookie: 'session=customer' } });
    assert.equal(customerMeta.status, 403);
    assert.equal((await fetch(`${base}/risk/summary?start=2026-01-01&end=2026-01-31`, { ...cookie })).status, 200);
    assert.equal((await fetch(`${base}/risk/summary?start=2026-01-01&end=2026-01-31&province=330000`, cookie)).status, 400);
    assert.equal((await fetch(`${base}/risk/summary?start=2026-01-01&end=2026-01-31&type=身故`, cookie)).status, 400);
    assert.equal((await fetch(`${base}/risk/claims?start=2026-01-01&end=2026-01-31&district=330106`, cookie)).status, 404);
    assert.equal((await fetch(`${base}/weather?city=330100`, cookie)).status, 404);
    assert.equal((await fetch(`${base}/meta`, { headers: { cookie: 'session=customer' } })).status, 403);
    assert.equal((await fetch(`${base}/session`, { headers: { cookie: 'session=customer' } })).status, 403);
    assert.equal((await fetch(`${base}/session`)).status, 200);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (previousMode === undefined) delete process.env.APP_MODE; else process.env.APP_MODE = previousMode;
    if (previousEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousEnv;
  }
});

test('commercial API refuses to start with an unconfigured session verifier', () => {
  const previousMode = process.env.APP_MODE, previousEnv = process.env.NODE_ENV;
  process.env.APP_MODE = 'commercial';
  process.env.NODE_ENV = 'production';
  try {
    assert.throws(() => createApp({ commercial: {
      audience: 'internal',
      repository: { getMeta: async () => ({}) as never, summarize: async () => ({}) as never },
      verifySession: Object.assign(async () => null, { configured: false }),
    } }), /会话验证器未配置/);
  } finally {
    if (previousMode === undefined) delete process.env.APP_MODE; else process.env.APP_MODE = previousMode;
    if (previousEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousEnv;
  }
});
