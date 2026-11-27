import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeClaimsApiResponse } from '../server/claims-api-response.js';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const range = { start: '2026-11-01', end: '2026-11-30' };
const response = (overrides: Record<string, unknown> = {}) => ({
  IsSuccess: true,
  MsgCode: 0,
  OData: [{ ByReportNo: 'C-1', CaseType: '意外医疗', InsuredActivity: '徒步', ClaimMoney: 1200.5, InsuredCity: '境内-浙江省-杭州市', CaseTime: '2026-10-29 10:00:00' }],
  TotalCount: 1,
  ...overrides,
});

test('API response uses the query date basis and single ClaimMoney without treating CaseTime as close date', () => {
  const normalized = normalizeClaimsApiResponse(response(), range)!;
  assert.equal(normalized.dateBasis, 'closed');
  assert.deepEqual(normalized.dateRange, range);
  assert.equal(normalized.amountBasis, 'claim-money');
  assert.equal(normalized.rows[0].amountMinor, 120050);
  assert.equal(normalized.rows[0].occurredAt, '2026-10-29T10:00:00+08:00');
  assert.equal(normalized.rows[0].reportedAt, undefined);
  assert.equal(normalized.rows[0].closedAt, undefined);
  assert.equal(normalized.rows[0].closedWindowStart, range.start);
  assert.equal(normalized.rows[0].closedWindowEndExclusive, range.end);
  assert.equal(normalized.rows[0].sourceId, 'C-1');
});

test('empty successful response does not create an empty batch', () => {
  assert.equal(normalizeClaimsApiResponse(response({ OData: [], TotalCount: 0 }), range), null);
});

test('API response refuses failed, incomplete, duplicate, or imprecise records', () => {
  assert.throws(() => normalizeClaimsApiResponse(response({ IsSuccess: false, MsgCode: 4 }), range), /业务请求失败/);
  assert.throws(() => normalizeClaimsApiResponse(response({ TotalCount: 2 }), range), /TotalCount/);
  assert.throws(() => normalizeClaimsApiResponse(response({ OData: [
    ...(response().OData as object[]), ...(response().OData as object[]),
  ], TotalCount: 2 }), range), /重复 ByReportNo/);
  assert.throws(() => normalizeClaimsApiResponse(response({ OData: [{ ...(response().OData as Array<Record<string, unknown>>)[0], ClaimMoney: 1.001 }] }), range), /两位小数/);
  assert.throws(() => normalizeClaimsApiResponse(response({ OData: [{ ...(response().OData as Array<Record<string, unknown>>)[0], ClaimMoney: -1 }] }), range), /负值/);
  assert.throws(() => normalizeClaimsApiResponse(response({ OData: [{ ...(response().OData as Array<Record<string, unknown>>)[0], CaseTime: '2026-02-30 10:00:00' }] }), range), /CaseTime 日期时间无效/);
});

test('local real-response staging does not require cloud approval and checks importer credentials before connecting', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'claims-stage-guard-'));
  const responsePath = path.join(directory, 'claims.json');
  try {
    await writeFile(responsePath, JSON.stringify(response()));
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/stage-claims-api-response.ts', responsePath, range.start, range.end], {
      encoding: 'utf8',
      env: {
        ...process.env,
        CLAIMS_DATA_ENVIRONMENT: 'test',
        SUPABASE_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa',
        SUPABASE_TEST_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa',
        CLAIMS_TEST_DATA_APPROVAL_REF: 'TEST-APPROVAL-1',
        CLAIMS_TEST_DATA_CLASSIFICATION: 'approved-real',
        CLAIMS_TEST_CLOUD_PROCESSING_APPROVAL_REF: '',
        CLAIMS_TEST_IMPORTER_PASSWORD: '',
      },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CLAIMS_TEST_IMPORTER_PASSWORD/);
    assert.equal(result.stdout, '');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
