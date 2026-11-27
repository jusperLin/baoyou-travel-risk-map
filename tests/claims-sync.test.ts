import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { closedClaimsSyncBoundaries, claimsSyncHoldReason, inheritReviewedMappings, normalizeClaimsSyncStartTime, normalizedClaimsDigest, type ClaimsReviewDecision, type ClaimsReviewSource } from '../server/claims-sync.js';
import { acquireClaimsSyncLock } from '../server/claims-sync-lock.js';
import { writeClaimsSyncEvent } from '../server/claims-sync-notifications.js';
import type { ImportAudit, ImportInput } from '../server/claims-store.js';

const rows: ImportInput['rows'] = [
  { sourceRow: 2, sourceId: 'B-2', typeRaw: '身故', locationRaw: '境内-浙江省-杭州市', amountMinor: 200, closedWindowStart: '2026-11-01', closedWindowEndExclusive: '2026-11-23' },
  { sourceRow: 1, sourceId: 'A-1', typeRaw: '意外医疗', locationRaw: '境内-浙江省-杭州市', amountMinor: 100, closedWindowStart: '2026-11-01', closedWindowEndExclusive: '2026-11-23' },
];

function audit(overrides: Partial<ImportAudit> = {}): ImportAudit {
  return {
    mode: 'pilot', version: 'a'.repeat(64), importedAt: '2026-11-23T00:00:00.000Z', earliestDate: '2026-01-01', latestDate: '2026-11-22',
    dateBasis: 'closed', amountBasis: 'claim-money', amountCurrency: 'CNY', amountUnit: '元', amountDefinition: 'ClaimMoney',
    inputCount: 5, includedCount: 4, excludedCount: 1, excludedPaidFen: 200, sourcePaidFen: 1000,
    registryVersion: 'registry', issueCount: 0, importedBy: 'claims_importer_user', pipelineVersion: 'pipeline',
    hiddenCount: 0, summaryRowCount: 0, includedPaidFen: 800, unknownCount: 0, unknownPaidFen: 0, byLocationLevel: { district: 4 },
    issues: [], notes: [], ...overrides,
  };
}

test('sync windows include one-year detail and every supported summary cutoff', () => {
  assert.deepEqual(closedClaimsSyncBoundaries('2025-01-01', '2026-11-23'), [
    '2025-11-23', '2026-05-27', '2026-08-25', '2026-10-24', '2026-11-16',
  ]);
  assert.deepEqual(closedClaimsSyncBoundaries('2026-10-01', '2026-11-23'), ['2026-10-24', '2026-11-16']);
});

test('sync baseline accepts optional Beijing time and normalizes date-only values', () => {
  assert.equal(normalizeClaimsSyncStartTime('2026-01-02'), '2026-01-02 00:00:00');
  assert.equal(normalizeClaimsSyncStartTime('2026-01-02 12:34:56'), '2026-01-02 12:34:56');
  assert.equal(normalizeClaimsSyncStartTime('2026-02-30 12:00:00'), undefined);
  assert.equal(normalizeClaimsSyncStartTime('2026-01-02 24:00:00'), undefined);
});

test('normalized response digest ignores upstream row ordering but changes with record content', () => {
  assert.equal(normalizedClaimsDigest(rows), normalizedClaimsDigest([...rows].reverse()));
  assert.notEqual(normalizedClaimsDigest(rows), normalizedClaimsDigest([{ ...rows[0], amountMinor: 201 }, rows[1]]));
});

test('verified location and type corrections carry forward only while raw source values stay unchanged', () => {
  const incoming: ImportInput['rows'] = [{ ...rows[0], locationRaw: '浙江省-未知市', typeRaw: '接口新类型' }];
  const previous: ClaimsReviewSource[] = [{ source_row: 7, source_id: 'B-2', source_data: { locationRaw: '浙江省-未知市', typeRaw: '接口新类型' },
    issues: ['地区无法识别', '案件类型未映射'], province_code: '330000', city_code: '330100', district_code: '330106', claim_type: '身故' }];
  const decisions: ClaimsReviewDecision[] = [
    { source_row: 7, issue_index: 0, resolution: 'location', reviewer: 'claims_reviewer_user', change_reference: 'REV-1' },
    { source_row: 7, issue_index: 1, resolution: 'type', reviewer: 'claims_reviewer_user', change_reference: 'REV-2' },
  ];
  inheritReviewedMappings(incoming, previous, decisions, 'b'.repeat(64));
  assert.equal(incoming[0].approvedLocationCode, '330106');
  assert.equal(incoming[0].approvedType, '身故');
  assert.deepEqual(incoming[0].reviewInheritance, { batchVersion: 'b'.repeat(64), locationReviewer: 'claims_reviewer_user', locationChangeReference: 'REV-1', typeReviewer: 'claims_reviewer_user', typeChangeReference: 'REV-2' });

  const changed = [{ ...incoming[0], locationRaw: '其他地区', approvedLocationCode: undefined, approvedType: undefined, reviewInheritance: undefined }];
  inheritReviewedMappings(changed, previous, decisions, 'b'.repeat(64));
  assert.equal(changed[0].approvedLocationCode, undefined);
  assert.equal(changed[0].approvedType, '身故');
});

test('inherited review lineage remains stable across subsequent automated batches', () => {
  const incoming: ImportInput['rows'] = [{ ...rows[0], locationRaw: '浙江省-未知市', typeRaw: '接口新类型' }];
  const previous: ClaimsReviewSource[] = [{ source_row: 1, source_id: 'B-2', source_data: {
    locationRaw: '浙江省-未知市', typeRaw: '接口新类型', approvedLocationCode: '330106', approvedType: '身故',
    reviewInheritance: { batchVersion: 'c'.repeat(64), locationReviewer: 'claims_reviewer_user', locationChangeReference: 'REV-1', typeReviewer: 'claims_reviewer_user', typeChangeReference: 'REV-2' },
  }, issues: [], province_code: '330000', city_code: '330100', district_code: '330106', claim_type: '身故' }];
  inheritReviewedMappings(incoming, previous, [], 'd'.repeat(64));
  assert.equal(incoming[0].reviewInheritance?.batchVersion, 'c'.repeat(64));
  assert.equal(normalizedClaimsDigest(incoming), normalizedClaimsDigest([{ ...incoming[0], sourceRow: 9 }]));
});

test('automatic sync keeps the last good batch on invalid snapshots but accepts full-snapshot removals', () => {
  assert.equal(claimsSyncHoldReason(audit({ inputCount: 0, includedCount: 0 }), 0), 'empty_response');
  assert.equal(claimsSyncHoldReason(audit({ includedPaidFen: 700 }), 0), 'reconciliation_failed');
  assert.equal(claimsSyncHoldReason(audit(), 0), undefined);
  assert.equal(claimsSyncHoldReason(audit(), 1), 'unresolved_data');
});

test('sync lock allows one runner and removes stale locks without deleting a live owner lock', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'claims-sync-lock-'));
  const lockPath = path.join(directory, 'claims-sync.lock');
  try {
    const release = acquireClaimsSyncLock(lockPath);
    assert.throws(() => acquireClaimsSyncLock(lockPath), /仍在运行/);
    release();
    await import('node:fs/promises').then(({ writeFile }) => writeFile(lockPath, '2147483647\nstale-token\n'));
    const recovered = acquireClaimsSyncLock(lockPath);
    recovered();
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('sync notification log contains only operational identifiers and never accepts a raw error body', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'claims-sync-log-'));
  try {
    let eventMessage = '';
    const result = writeClaimsSyncEvent({ runId: 'run-1', status: 'held', code: 'unresolved_data', version: 'a'.repeat(64), inputCount: 10 }, {
      directory, eventWriter: message => { eventMessage = message; return true; },
    });
    const contents = await readFile(result.eventLogPath, 'utf8');
    assert.equal(result.eventLogWritten, true);
    assert.match(contents, /unresolved_data/);
    assert.doesNotMatch(contents, /sourceId|ClaimMoney|client_secret|CaseTime/);
    assert.doesNotMatch(eventMessage, /sourceId|client_secret/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
