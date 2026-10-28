import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocationResolver } from '../server/locations.js';
import { activateClaimsBatch, importClaims, loadClaimsSnapshot, openClaimsDb, rollbackClaimsBatch, type ImportInput } from '../server/claims-store.js';
import { registry } from '../server/data.js';
import { querySchema, summarize } from '../server/queries.js';
import { createApp } from '../server/app.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { get } from 'node:http';

test('Chinese names resolve by administrative lineage without inventing districts or phone codes', () => {
  const resolve = createLocationResolver(registry);
  assert.equal(resolve('境内-浙江省-杭州市').cityCode, '330100');
  assert.equal(resolve('浙江省-杭州市-西湖区').districtCode, '330106');
  assert.equal(resolve('境内-北京市').districtCode, undefined);
  assert.equal(resolve('境内-海南省-省直辖县级行政单位').provinceCode, '460000');
  assert.equal(resolve('境内-海南省-省直辖县级行政单位').districtCode, undefined);
  assert.equal(resolve('朝阳区').scope, 'unknown');
  assert.equal(resolve('浙江省-不存在的市-西湖区').districtCode, undefined);
  assert.equal(resolve('上海市', '330100').scope, 'unknown');
  assert.equal(resolve('', '0571').scope, 'unknown');
  assert.equal(resolve('', '330106').districtCode, '330106');
  assert.equal(resolve('境内-湖北省-襄樊市').method, 'alias');
  for (const place of ['境外-泰国', '韩国', '境外-香港', '境内-香港特别行政区']) assert.equal(resolve(place).scope, 'excluded');
  for (const code of ['710000', '810000', '820000']) assert.equal(resolve('', code).scope, 'excluded');
  assert.equal(resolve('').scope, 'unknown');
});

test('commercial batches stay staged until reviewed, activate atomically, and can roll back with an audit trail', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'travel-commercial-release-'));
  const db = await openClaimsDb(directory);
  try {
    const first = input();
    const firstAudit = await importClaims(db, first, registry, { activate: false });
    assert.equal((await db.query('SELECT * FROM claim_current_batch')).rows.length, 0);
    await assert.rejects(activateClaimsBatch(db, firstAudit.version, 'postgres', 'CHANGE-100', undefined, true), /导入数据库身份分离/);
    await activateClaimsBatch(db, firstAudit.version, 'data-reviewer', 'CHANGE-101', {
      reference: 'FIN-101', currency: 'CNY', unit: '元', definition: '累计实付',
    }, true);
    const originalSource = await db.query('SELECT source_data FROM claim_source_record WHERE batch_id = $1 AND source_row = 2', [firstAudit.version]);
    await assert.rejects(db.query('UPDATE claim_source_record SET source_data = source_data || \'{"locationRaw":"不允许覆盖"}\' WHERE batch_id = $1 AND source_row = 2', [firstAudit.version]), /immutable/);
    await assert.rejects(db.query(
      `INSERT INTO claim_source_record(batch_id, source_row, source_id, source_system, scope, source_data, issues)
       VALUES ($1, 99, 'PRIVATE-NEW', 'travel-claims', 'mainland', '{}'::jsonb, '[]'::jsonb)`, [firstAudit.version],
    ), /Released claim batches are immutable/);
    await assert.rejects(db.query(
      'DELETE FROM claim_source_record WHERE batch_id = $1 AND source_row = 2', [firstAudit.version],
    ), /Released claim batches are immutable/);
    await assert.rejects(db.query('UPDATE claim_case SET claim_type = \'身故\' WHERE batch_id = $1', [firstAudit.version]), /immutable/);
    await assert.rejects(db.query(
      `INSERT INTO claim_case(batch_id, display_id, reported_on, claim_type, amount_minor, public_record)
       VALUES ($1, 'CASE-NEW', '2026-01-02', '类型未明确', 1, '{}'::jsonb)`, [firstAudit.version],
    ), /Released claim batches are immutable/);
    await assert.rejects(db.query(
      'DELETE FROM claim_case WHERE batch_id = $1 AND display_id = (SELECT display_id FROM claim_case WHERE batch_id = $1 LIMIT 1)', [firstAudit.version],
    ), /Released claim batches are immutable/);
    assert.deepEqual((await db.query('SELECT source_data FROM claim_source_record WHERE batch_id = $1 AND source_row = 2', [firstAudit.version])).rows, originalSource.rows);
    const released = await db.query<{ amount_metric_approved: boolean; amount_metric_currency: string; amount_metric_unit: string; amount_metric_definition: string }>(
      'SELECT amount_metric_approved, amount_metric_currency, amount_metric_unit, amount_metric_definition FROM claim_active_dataset',
    );
    assert.deepEqual(released.rows[0], { amount_metric_approved: true, amount_metric_currency: 'CNY', amount_metric_unit: '元', amount_metric_definition: '累计实付' });
    const publicSummary = await db.query<{ child_code: string; claim_count: number; amount_minor: number }>(
      'SELECT child_code, claim_count, amount_minor FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,TRUE,$3) ORDER BY child_code',
      [firstAudit.earliestDate, firstAudit.latestDate, firstAudit.version],
    );
    assert(publicSummary.rows.length > 0);
    assert(publicSummary.rows.every(row => row.claim_count === null && row.amount_minor === null));
    await assert.rejects(db.query(
      "SELECT * FROM claim_public_summary('2026-01-01','2026-01-31','all',NULL,NULL,FALSE,TRUE,'" + firstAudit.version + "')",
    ), /fixed to the released full date range/);
    await assert.rejects(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'all\',\'330000\',NULL,FALSE,FALSE,$3)',
      [firstAudit.earliestDate, firstAudit.latestDate, firstAudit.version],
    ), /limited to the nationwide province summary/);
    await db.exec(readFileSync(new URL('../server/claims-production-roles.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../server/claims-production-grants.sql', import.meta.url), 'utf8'));
    await db.exec('SET ROLE claims_api');
    const roleSummary = await db.query<{ claim_count: number | null; amount_minor: string | null }>(
      'SELECT claim_count, amount_minor FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,TRUE,$3)',
      [firstAudit.earliestDate, firstAudit.latestDate, firstAudit.version],
    );
    assert(roleSummary.rows.length > 0 && roleSummary.rows.every(row => row.claim_count === null && row.amount_minor === null));
    const roleMeta = await db.query<{ included_count: string | null; unknown_location_count: string | null }>('SELECT included_count, unknown_location_count FROM claim_active_dataset');
    assert.deepEqual(roleMeta.rows[0], { included_count: null, unknown_location_count: null });
    await assert.rejects(db.query('SELECT * FROM claim_case'), /permission denied/);
    await assert.rejects(db.query('SELECT * FROM claim_source_record'), /permission denied/);
    await db.exec('RESET ROLE');

    const second = input(); second.fileSha256 = 'd'.repeat(64);
    const secondAudit = await importClaims(db, second, registry, { activate: false });
    assert.equal((await db.query<{ batch_id: string }>('SELECT batch_id FROM claim_current_batch')).rows[0].batch_id, firstAudit.version);
    await activateClaimsBatch(db, secondAudit.version, 'data-reviewer', 'CHANGE-102', undefined, true);
    const forcedAmount = await db.query<{ amount_minor: string | null }>(
      'SELECT amount_minor FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,TRUE,$3)',
      [secondAudit.earliestDate, secondAudit.latestDate, secondAudit.version],
    );
    assert(forcedAmount.rows.every(row => row.amount_minor === null));
    await assert.rejects(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,FALSE,$3)',
      [firstAudit.earliestDate, firstAudit.latestDate, firstAudit.version],
    ), /Active claims batch changed during query/);
    await rollbackClaimsBatch(db, firstAudit.version, 'release-operator', 'ROLLBACK-103');
    assert.equal((await db.query<{ batch_id: string }>('SELECT batch_id FROM claim_current_batch')).rows[0].batch_id, firstAudit.version);
    assert.deepEqual((await db.query<{ action: string }>('SELECT action FROM claim_batch_activation ORDER BY id')).rows.map(row => row.action), ['activate', 'activate', 'rollback']);
    await assert.rejects(rollbackClaimsBatch(db, 'missing-version', 'release-operator', 'ROLLBACK-104'), /从未通过复核激活/);
  } finally {
    await db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('database aggregation refuses amounts without a batch-level finance approval even when requested directly', async () => {
  const db = await openClaimsDb('memory://');
  try {
    const dense = input(); dense.fileSha256 = 'f'.repeat(64);
    dense.rows = Array.from({ length: 23 }, (_, index) => ({ ...dense.rows[0], sourceRow: index + 2, sourceId: `DENSE-${index + 1}`, locationRaw: index < 3 ? '浙江省' : '江苏省', reportedAt: `2026-01-0${index < 3 ? '2' : '3'}T12:00:00`, amountMinor: 100 }));
    const audit = await importClaims(db, dense, registry, { activate: false });
    await activateClaimsBatch(db, audit.version, 'release-operator', 'CHANGE-DENSE', undefined, true);
    const rows = await db.query<{ child_code: string; claim_count: number | null; amount_minor: string | null; suppressed: boolean; scope_suppressed: boolean }>(
      'SELECT child_code, claim_count, amount_minor, suppressed, scope_suppressed FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,TRUE,$3)',
      [audit.earliestDate, audit.latestDate, audit.version],
    );
    assert.equal(rows.rows.length, 2);
    assert(rows.rows.every(row => row.claim_count === null && row.amount_minor === null && row.suppressed));
    assert(rows.rows.every(row => !row.scope_suppressed));

    await assert.rejects(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,FALSE,$3)',
      ['2026-01-02', '2026-01-02', audit.version],
    ), /fixed to the released full date range/);
    await assert.rejects(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'门诊意外医疗\',NULL,NULL,FALSE,FALSE,$3)',
      [audit.earliestDate, audit.latestDate, audit.version],
    ), /fixed to the released full date range/);
    await assert.rejects(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'all\',\'330000\',NULL,FALSE,FALSE,$3)',
      [audit.earliestDate, audit.latestDate, audit.version],
    ), /nationwide province summary/);
  } finally { await db.close(); }
});

function input(): ImportInput {
  const places = ['浙江省-杭州市-西湖区', '浙江省-杭州市', '浙江省', '', '境外-泰国'];
  return { fileSha256: 'a'.repeat(64), sourceName: 'synthetic.xls', sheet: 'Sheet0', hiddenCount: 2, summaryRowCount: 1,
    rows: places.map((locationRaw, i) => ({ sourceRow: i + 2, sourceId: `PRIVATE-${i}`, product: '旅行测试', plan: '计划A', typeRaw: i === 3 ? '' : '门诊意外医疗',
      statusRaw: i === 2 ? '放弃理赔' : ' 已报案', reason: '', activity: '', locationRaw, reportedAt: '2026-01-02T12:00:00', closedAt: null, amountMinor: (i + 1) * 100, estimatedMinor: 0 })) };
}

test('transactional import reconciles, is idempotent, preserves statuses privately and exposes only whitelisted fields', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'travel-claims-test-'));
  let db = await openClaimsDb(directory);
  try {
    const fixture = input();
    const audit = await importClaims(db, fixture, registry);
    assert.equal(audit.inputCount, 5); assert.equal(audit.includedCount, 4); assert.equal(audit.excludedCount, 1);
    assert.equal(audit.sourcePaidFen, 1500); assert.equal(audit.includedPaidFen, 1000); assert.equal(audit.unknownPaidFen, 400);
    const firstIds = (await db.query('SELECT display_id FROM claim_case ORDER BY display_id')).rows;
    assert.deepEqual(await importClaims(db, fixture, registry), audit);
    assert.deepEqual((await db.query('SELECT display_id FROM claim_case ORDER BY display_id')).rows, firstIds);
    const statuses = await db.query<{ value: string }>("SELECT source_data->>'statusRaw' AS value FROM claim_source_record ORDER BY source_row");
    assert.equal(statuses.rows[0].value, ' 已报案'); assert.equal(statuses.rows[2].value, '放弃理赔');
    const invalid = input(); invalid.fileSha256 = 'b'.repeat(64); invalid.rows[1].sourceId = invalid.rows[0].sourceId;
    await assert.rejects(importClaims(db, invalid, registry), /编号重复/);
    assert.equal((await db.query<{ batch_id: string }>('SELECT batch_id FROM claim_current_batch')).rows[0].batch_id, audit.version);
    await db.close();
    const snapshot = await loadClaimsSnapshot(directory);
    assert(snapshot.claims.every(c => c.id.startsWith('CASE-') && !c.occurredOn));
    const query = querySchema.parse({ start: '2026-01-01', end: '2026-01-31' });
    const national = summarize(snapshot, registry, query);
    assert.equal(national.totalCount, 4); assert.equal(national.unallocatedCount, 1);
    assert.equal(national.regions.reduce((a, b) => a + (b.paidFen ?? 0), 0) + national.unallocatedPaidFen!, national.totalPaidFen);
    const province = summarize(snapshot, registry, { ...query, province: '330000' });
    assert.equal(province.totalCount, 3); assert.equal(province.unallocatedCount, 1);
    const city = summarize(snapshot, registry, { ...query, province: '330000', city: '330100' });
    assert.equal(city.totalCount, 2); assert.equal(city.unallocatedCount, 1);
    const server = createApp({ snapshot }).listen(0, '127.0.0.1');
    try {
      await new Promise<void>(resolve => server.once('listening', resolve));
      const port = (server.address() as { port: number }).port;
      const base = `http://127.0.0.1:${port}/api/v1/`;
      const response = await fetch(base + 'risk/claims?start=2026-01-01&end=2026-01-31&district=330106');
      const text = await response.text(); assert.equal(response.status, 200);
      for (const privateField of ['PRIVATE-', 'sourceId', 'statusRaw', 'product', 'sourceRow', 'locationRaw', 'sourceData']) assert(!text.includes(privateField));
      const rejected = await new Promise<number | undefined>((resolve, reject) => {
        get(base + 'meta', { headers: { Host: 'example.com' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject);
      }); assert.equal(rejected, 403);
      const session = await (await fetch(base + 'session')).json(); assert.equal(session.mode, 'pilot'); assert.equal(session.authenticated, false);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
    db = await openClaimsDb(directory);
    const revised = input(); revised.fileSha256 = 'c'.repeat(64); revised.rows[0].amountMinor = 120;
    await importClaims(db, revised, registry);
    assert.equal((await db.query('SELECT * FROM claim_import_batch')).rows.length, 2);
    const updatedIds = (await db.query('SELECT DISTINCT display_id FROM claim_case ORDER BY display_id')).rows;
    assert.deepEqual(updatedIds, firstIds);
    const otherSource = input(); otherSource.sourceSystem = 'separate-claims-platform'; otherSource.fileSha256 = 'e'.repeat(64);
    await importClaims(db, otherSource, registry, { activate: false });
    const identities = await db.query<{ source_system: string; source_id: string; display_id: string }>('SELECT source_system, source_id, display_id FROM claim_identity ORDER BY source_system, source_id');
    assert.equal(identities.rows.length, 10);
    assert.notEqual(identities.rows.find(row => row.source_system === 'travel-claims' && row.source_id === 'PRIVATE-0')?.display_id,
      identities.rows.find(row => row.source_system === 'separate-claims-platform' && row.source_id === 'PRIVATE-0')?.display_id);
  } finally { if (!db.closed) await db.close(); await rm(directory, { recursive: true, force: true }); }
});
