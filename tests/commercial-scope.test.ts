import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CommercialRepository } from '../server/commercial-repository.js';
import { registry } from '../server/data.js';
import { activateClaimsBatch, importClaims, openClaimsDb } from '../server/claims-store.js';
import type { ImportInput } from '../server/claims-store.js';
import { querySchema } from '../server/queries.js';

test('commercial metadata and summary stay within mainland China even if a staged batch contains non-mainland codes', async () => {
  const db = await openClaimsDb('memory://');
  try {
    const input: ImportInput = {
      fileSha256: '9'.repeat(64), sourceName: 'scope-fixture.xlsx', sheet: 'Claims', hiddenCount: 0, summaryRowCount: 0,
      rows: Array.from({ length: 12 }, (_, index) => ({
        sourceRow: index + 2, sourceId: `SCOPE-${index + 1}`, typeRaw: '门诊意外医疗',
        locationRaw: '浙江省', reportedAt: '2026-01-02T12:00:00',
        amountMinor: 100, estimatedMinor: 0,
      })),
    };
    const batch = await importClaims(db, input, registry, { activate: false });
    await db.query(
      `INSERT INTO claim_case(batch_id, display_id, reported_on, province_code, city_code, district_code, claim_type, amount_minor, public_record)
       SELECT $1, 'NON-MAINLAND-' || n::text, DATE '2026-01-02', '810000', '810000', '810001', '门诊意外医疗', 100, '{}'::jsonb
         FROM generate_series(1, 20) n`, [batch.version],
    );
    await activateClaimsBatch(db, batch.version, 'release-operator', 'SCOPE-RELEASE');

    const repository = new CommercialRepository(db as never, registry, '2026-01-03');
    const meta = await repository.getMeta();
    assert.equal(meta.provinces.length, 31);
    assert(!meta.provinces.some(region => ['710000', '810000', '820000'].includes(region.adcode)));
    assert(!meta.districts.some(region => ['710000', '810000', '820000'].includes(region.provinceCode)));
    assert.equal(meta.coverage?.includedCount, 12);

    const summary = await repository.summarize(querySchema.parse({ start: batch.earliestDate, end: batch.latestDate }));
    assert.equal(summary.totalCount, 12);
    assert(!summary.regions.some(region => ['710000', '810000', '820000'].includes(region.adcode)));
    const filtered = await repository.summarize(querySchema.parse({ start: '2026-01-02', end: '2026-01-02', type: '门诊意外医疗', province: '330000' }));
    assert.equal(filtered.totalCount, 12);
    assert.equal(filtered.regions[0]?.level, 'city');
  } finally { await db.close(); }
});
