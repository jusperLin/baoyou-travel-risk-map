import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openClaimsDb, importClaims } from '../server/claims-store.js';
import { registry } from '../server/data.js';

test('staged source values and review issue indexes cannot be rewritten', async () => {
  const db = await openClaimsDb('memory://');
  try {
    const audit = await importClaims(db, {
      fileSha256: '9'.repeat(64), sourceName: 'review-fixture.csv', sourceSystem: 'claims-fixture',
      sheet: 'Sheet0', hiddenCount: 0, summaryRowCount: 0,
      rows: [{ sourceRow: 2, sourceId: 'PRIVATE-1', product: '旅行', plan: '', typeRaw: '', statusRaw: '报案',
        reason: '', activity: '', locationRaw: '', reportedAt: '2026-01-02T12:00:00', closedAt: null,
        amountMinor: 100, estimatedMinor: 0 }],
    }, registry, { activate: false });
    const before = await db.query<{ source_data: unknown; issues: string[] }>(
      'SELECT source_data, issues FROM claim_source_record WHERE batch_id = $1 AND source_row = 2', [audit.version],
    );
    assert.equal(before.rows[0].issues.length, 3);
    await assert.rejects(db.query(
      "UPDATE claim_source_record SET issues = issues - 0 WHERE batch_id = $1 AND source_row = 2", [audit.version],
    ), /immutable/);
    await assert.rejects(db.query(
      "UPDATE claim_source_record SET source_data = source_data || '{\"locationRaw\":\"浙江省\"}' WHERE batch_id = $1 AND source_row = 2", [audit.version],
    ), /immutable/);
    const after = await db.query<{ source_data: unknown; issues: string[] }>(
      'SELECT source_data, issues FROM claim_source_record WHERE batch_id = $1 AND source_row = 2', [audit.version],
    );
    assert.deepEqual(after.rows, before.rows);
  } finally {
    await db.close();
  }
});
