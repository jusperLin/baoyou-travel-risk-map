import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocationResolver } from '../server/locations.js';
import { activateClaimsBatch, CLAIMS_AUTO_RELEASE_DEFINITION, getUnsafeClaimsAutoReleaseIssues, importClaims, isClaimsAutoReleaseSafeIssue, loadClaimsSnapshot, loadClaimsSnapshotFromDatabase, openClaimsDb, rollbackClaimsBatch, type ImportInput } from '../server/claims-store.js';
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
      'SELECT child_code, claim_count, amount_minor FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,TRUE,$3,NULL,FALSE) ORDER BY child_code',
      [firstAudit.earliestDate, firstAudit.latestDate, firstAudit.version],
    );
    assert(publicSummary.rows.length > 0);
    assert(publicSummary.rows.every(row => row.claim_count === null && row.amount_minor === null));
    const filteredSummary = await db.query(
      "SELECT * FROM claim_public_summary('2026-01-02','2026-01-02','all',NULL,NULL,FALSE,TRUE,'" + firstAudit.version + "',NULL,FALSE)",
    );
    assert(filteredSummary.rows.length > 0);
    await assert.doesNotReject(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'all\',\'330000\',NULL,FALSE,FALSE,$3,NULL,FALSE)',
      [firstAudit.earliestDate, firstAudit.latestDate, firstAudit.version],
    ));
    await db.exec(readFileSync(new URL('../server/claims-production-roles.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../server/claims-production-grants.sql', import.meta.url), 'utf8'));
    await db.exec('SET ROLE claims_api');
    const roleSummary = await db.query<{ claim_count: number | null; amount_minor: string | null }>(
      'SELECT claim_count, amount_minor FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,TRUE,$3,NULL,FALSE)',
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
      'SELECT amount_minor FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,TRUE,$3,NULL,FALSE)',
      [secondAudit.earliestDate, secondAudit.latestDate, secondAudit.version],
    );
    assert(forcedAmount.rows.every(row => row.amount_minor === null));
    await assert.rejects(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,FALSE,$3,NULL,FALSE)',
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

test('automatic activation publishes preapproved aggregate-safe issues and rejects new issue categories', async () => {
  assert.equal(isClaimsAutoReleaseSafeIssue('案件类型未映射，保留为未分类'), true);
  assert.equal(isClaimsAutoReleaseSafeIssue('下级地区未明确，仅保留已知省份'), true);
  assert.equal(isClaimsAutoReleaseSafeIssue('新问题类别'), false);
  assert.deepEqual(getUnsafeClaimsAutoReleaseIssues(['下级地区未明确，仅保留已知省份', '新问题类别', '新问题类别']), ['新问题类别']);
  const db = await openClaimsDb('memory://');
  try {
    const clean = input();
    clean.fileSha256 = 'f'.repeat(64);
    clean.amountBasis = 'claim-money';
    clean.amountDefinition = CLAIMS_AUTO_RELEASE_DEFINITION;
    clean.approvalReference = 'TEST-DATA-APPROVAL';
    clean.rows = clean.rows.slice(0, 3).map((row, index) => ({ ...row, sourceRow: index + 1, typeRaw: '意外医疗' }));
    const batch = await importClaims(db, clean, registry, { activate: false });
    assert.equal(batch.issueCount, 0);
    await activateClaimsBatch(db, batch.version, 'claims_releaser_user', 'AUTO-SYNC-test', {
      reference: 'FIN-APPROVAL-1', currency: 'CNY', unit: '元', definition: CLAIMS_AUTO_RELEASE_DEFINITION,
    }, false, 'automatic');
    const release = await db.query<{ reviewed_by: string | null; release_mode: string; unresolved_acknowledged: boolean }>(
      'SELECT reviewed_by,release_mode,unresolved_acknowledged FROM claim_batch_release WHERE batch_id=$1', [batch.version],
    );
    assert.deepEqual(release.rows[0], { reviewed_by: null, release_mode: 'automatic', unresolved_acknowledged: false });

    const safeIssues = input();
    safeIssues.fileSha256 = 'e'.repeat(64);
    safeIssues.amountBasis = 'claim-money';
    safeIssues.amountDefinition = CLAIMS_AUTO_RELEASE_DEFINITION;
    safeIssues.approvalReference = 'TEST-DATA-APPROVAL';
    const safeBatch = await importClaims(db, safeIssues, registry, { activate: false });
    assert(safeBatch.issueCount > 0);
    await activateClaimsBatch(db, safeBatch.version, 'claims_releaser_user', 'AUTO-SYNC-safe-issues', {
      reference: 'FIN-APPROVAL-1', currency: 'CNY', unit: '元', definition: CLAIMS_AUTO_RELEASE_DEFINITION,
    }, false, 'automatic');
    const safeRelease = await db.query<{ unresolved_acknowledged: boolean }>(
      'SELECT unresolved_acknowledged FROM claim_batch_release WHERE batch_id=$1', [safeBatch.version],
    );
    assert.equal(safeRelease.rows[0].unresolved_acknowledged, true);

  } finally { await db.close(); }
});

test('database aggregation refuses amounts without a batch-level finance approval even when requested directly', async () => {
  const db = await openClaimsDb('memory://');
  try {
    const dense = input(); dense.fileSha256 = 'f'.repeat(64);
    dense.rows = Array.from({ length: 23 }, (_, index) => ({ ...dense.rows[0], sourceRow: index + 2, sourceId: `DENSE-${index + 1}`, locationRaw: index < 3 ? '浙江省' : '江苏省', reportedAt: `2026-01-0${index < 3 ? '2' : '3'}T12:00:00`, amountMinor: 100 }));
    const audit = await importClaims(db, dense, registry, { activate: false });
    await activateClaimsBatch(db, audit.version, 'release-operator', 'CHANGE-DENSE', undefined, true);
    const rows = await db.query<{ child_code: string; claim_count: number | null; amount_minor: string | null; suppressed: boolean; scope_suppressed: boolean }>(
      'SELECT child_code, claim_count, amount_minor, suppressed, scope_suppressed FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,TRUE,$3,NULL,FALSE)',
      [audit.earliestDate, audit.latestDate, audit.version],
    );
    assert.equal(rows.rows.length, 2);
    assert(rows.rows.every(row => row.claim_count === null && row.amount_minor === null && row.suppressed));
    assert(rows.rows.every(row => !row.scope_suppressed));

    await assert.doesNotReject(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'all\',NULL,NULL,FALSE,FALSE,$3,NULL,FALSE)',
      ['2026-01-02', '2026-01-02', audit.version],
    ));
    await assert.doesNotReject(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'门诊意外医疗\',NULL,NULL,FALSE,FALSE,$3,NULL,FALSE)',
      [audit.earliestDate, audit.latestDate, audit.version],
    ));
    await assert.doesNotReject(db.query(
      'SELECT * FROM claim_public_summary($1::date,$2::date,\'all\',\'330000\',NULL,FALSE,FALSE,$3,NULL,FALSE)',
      [audit.earliestDate, audit.latestDate, audit.version],
    ));
  } finally { await db.close(); }
});

test('pilot preview selects the newest staged batch without activating it', async () => {
  const db = await openClaimsDb('memory://');
  try {
    const released = await importClaims(db, input(), registry);
    const staged = input(); staged.fileSha256 = 'd'.repeat(64); staged.rows[0].amountMinor = 900;
    staged.rows[0].occurredAt = '2026-01-02T10:00:00+08:00';
    const stagedAudit = await importClaims(db, staged, registry, { activate: false });
    await db.query(`UPDATE claim_case SET public_record=public_record-'occurredOn'
      WHERE batch_id=$1 AND display_id=(SELECT display_id FROM claim_identity WHERE source_id='PRIVATE-0')`, [stagedAudit.version]);
    const preview = await loadClaimsSnapshotFromDatabase(db, { previewLatestStaged: true });
    const identity = await db.query<{ display_id: string }>('SELECT display_id FROM claim_identity WHERE source_id=$1', ['PRIVATE-0']);
    assert.equal(preview.dataset?.version, stagedAudit.version);
    assert.equal(preview.dataset?.previewOnly, true);
    const previewClaim = preview.claims.find(claim => claim.id === identity.rows[0].display_id);
    assert.equal(previewClaim?.paidFen, 900);
    assert.equal(previewClaim?.occurredOn, '2026-01-02T10:00:00+08:00');
    assert.equal((await db.query<{ batch_id: string }>('SELECT batch_id FROM claim_current_batch')).rows[0].batch_id, released.version);
  } finally { await db.close(); }
});

function input(): ImportInput {
  const places = ['浙江省-杭州市-西湖区', '浙江省-杭州市', '浙江省', '', '境外-泰国'];
  return { fileSha256: 'a'.repeat(64), sourceName: 'synthetic.xls', sheet: 'Sheet0', hiddenCount: 2, summaryRowCount: 1,
    rows: places.map((locationRaw, i) => ({ sourceRow: i + 2, sourceId: `PRIVATE-${i}`, typeRaw: i === 3 ? '' : '门诊意外医疗',
      locationRaw, reportedAt: '2026-01-02T12:00:00', amountMinor: i * 100, estimatedMinor: i * 10 })) };
}

test('transactional import combines amounts, counts zero-amount cases, strips removed fields and exposes only whitelisted fields', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'travel-claims-test-'));
  let db = await openClaimsDb(directory);
  try {
    const fixture = input();
    Object.assign(fixture.rows[0], { activityRaw: '徒步', narrativeRaw: '旅途中发生意外', occurredAt: '2026-01-02T10:00:00+08:00', product: '旧产品字段', statusRaw: '不应保存的状态', closedAt: '2026-01-03', reason: '不应保存的原因', activity: '不应保存的活动类型' });
    const audit = await importClaims(db, fixture, registry);
    assert.equal(audit.inputCount, 5); assert.equal(audit.includedCount, 4); assert.equal(audit.excludedCount, 1);
    assert.equal(audit.sourcePaidFen, 1100); assert.equal(audit.includedPaidFen, 660); assert.equal(audit.unknownPaidFen, 330);
    const firstIds = (await db.query('SELECT display_id FROM claim_case ORDER BY display_id')).rows;
    assert.deepEqual(await importClaims(db, fixture, registry), audit);
    assert.deepEqual((await db.query('SELECT display_id FROM claim_case ORDER BY display_id')).rows, firstIds);
    const storedSource = await db.query<{ source_data: Record<string, unknown> }>(
      'SELECT source_data FROM claim_source_record WHERE batch_id = $1 AND source_row = 2', [audit.version],
    );
    assert.equal(storedSource.rows[0].source_data.activityRaw, '徒步');
    for (const removedField of ['product', 'statusRaw', 'closedAt', 'reason', 'activity']) assert(!(removedField in storedSource.rows[0].source_data));
    const invalid = input(); invalid.fileSha256 = 'b'.repeat(64); invalid.rows[1].sourceId = invalid.rows[0].sourceId;
    await assert.rejects(importClaims(db, invalid, registry), /编号重复/);
    assert.equal((await db.query<{ batch_id: string }>('SELECT batch_id FROM claim_current_batch')).rows[0].batch_id, audit.version);
    await db.close();
    const snapshot = await loadClaimsSnapshot(directory);
    assert(snapshot.claims.every(c => c.id.startsWith('CASE-')));
    assert.equal(snapshot.claims.find(c => c.occurredOn)?.occurredOn, '2026-01-02T10:00:00+08:00');
    assert(snapshot.claims.filter(c => !c.occurredOn).length > 0);
    assert.equal(snapshot.claims.find(c => c.activityType)?.activityType, '徒步');
    assert.equal(snapshot.claims.find(c => c.caseNarrative)?.caseNarrative, '旅途中发生意外');
    const query = querySchema.parse({ start: '2026-01-01', end: '2026-01-31' });
    const national = summarize(snapshot, registry, query);
    assert.equal(national.totalCount, 4); assert.equal(national.totalPaidFen, 660); assert.equal(national.unallocatedCount, 1);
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
      assert(text.includes('"activityType":"徒步"'));
      assert(text.includes('"caseNarrative":"旅途中发生意外"'));
      assert(text.includes('"occurredOn":"2026-01-02T10:00:00+08:00"'));
      for (const privateField of ['PRIVATE-', 'sourceId', 'statusRaw', 'product', 'sourceRow', 'locationRaw', 'sourceData', 'activityRaw', 'closedWindowStart', 'closedWindowEndExclusive']) assert(!text.includes(privateField));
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

test('closed-date ClaimMoney batch keeps the requested range and does not add estimated amounts', async () => {
  const db = await openClaimsDb('memory://');
  try {
    const fixture = input();
    fixture.fileSha256 = 'f'.repeat(64);
    fixture.dateBasis = 'closed';
    fixture.dateRange = { start: '2026-01-01', end: '2026-01-31' };
    fixture.amountBasis = 'claim-money';
    fixture.amountDefinition = 'ClaimMoney';
    fixture.approvalReference = 'TEST-DATA-APPROVAL-1';
    fixture.rows = fixture.rows.map((row, index) => {
      const { reportedAt: _reportedAt, estimatedMinor: _estimatedMinor, ...apiRow } = row;
      return { ...apiRow, ...(index === 0 ? { occurredAt: '2026-01-02T10:00:00+08:00' } : {}), closedAt: `2026-01-0${index + 2}`,
        closedWindowStart: '2026-01-01', closedWindowEndExclusive: '2026-01-31' };
    });

    const audit = await importClaims(db, fixture, registry, { activate: false });
    assert.equal(audit.dateBasis, 'closed');
    assert.equal(audit.amountBasis, 'claim-money');
    assert.equal(audit.amountDefinition, 'ClaimMoney');
    assert.equal(audit.approvalReference, 'TEST-DATA-APPROVAL-1');
    assert.equal(audit.earliestDate, '2026-01-01');
    assert.equal(audit.latestDate, '2026-01-30');
    assert.equal(audit.sourcePaidFen, 1000);
    assert.equal(audit.includedPaidFen, 600);
    const occurred = await db.query<{ occurred_at: string | null }>(
      'SELECT occurred_at FROM claim_case WHERE batch_id = $1 AND display_id = (SELECT display_id FROM claim_identity WHERE source_id = \'PRIVATE-0\')', [audit.version],
    );
    assert.equal(new Date(occurred.rows[0].occurred_at!).toISOString(), '2026-01-02T02:00:00.000Z');
    const rows = await db.query<{ reported_on: string | null; closed_on: string | null; closed_window_start: string | null; closed_window_end_exclusive: string | null; amount_minor: number }>(
      'SELECT reported_on,closed_on,closed_window_start,closed_window_end_exclusive,amount_minor FROM claim_case WHERE batch_id = $1 ORDER BY display_id', [audit.version],
    );
    assert(rows.rows.every(row => row.reported_on === null && row.closed_on !== null));
    const dateOnly = (value: Date | string | null) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
    assert.deepEqual(rows.rows.map(row => [dateOnly(row.closed_window_start), dateOnly(row.closed_window_end_exclusive)]),
      Array.from({ length: rows.rows.length }, () => ['2026-01-01', '2026-01-31']));
    assert.equal(rows.rows.reduce((sum, row) => sum + Number(row.amount_minor), 0), 600);
  } finally { await db.close(); }
});
