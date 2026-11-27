import '../server/load-local-env.js';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { registry } from '../server/data.js';
import { loadClaimsSnapshotFromDatabase } from '../server/claims-store.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';
import { querySchema, summarize, paginateClaims } from '../server/queries.js';

const database = await openSqlServerClaimsDb('pilot_api');
const snapshot = await loadClaimsSnapshotFromDatabase(database, { requireReleased: true });
await database.close();
const info = snapshot.dataset!;
const query = querySchema.parse({ start: info.earliestDate, end: info.latestDate });
let scopesChecked = 0;
for (const scope of [{}, ...registry.provinces.map(p => ({ province: p.adcode })), ...registry.cities.map(c => ({ province: c.provinceCode, city: c.adcode }))]) {
  const summary = summarize(snapshot, registry, { ...query, ...scope });
  assert.equal(summary.regions.reduce((sum, r) => sum + (r.count ?? 0), 0) + (summary.unallocatedCount ?? 0), summary.totalCount);
  assert.equal(summary.regions.reduce((sum, r) => sum + (r.paidFen ?? 0), 0) + (summary.unallocatedPaidFen ?? 0), summary.totalPaidFen);
  const unallocated = paginateClaims(snapshot, registry, { ...query, ...scope, unallocated: '1' });
  assert.equal(unallocated.total, summary.unallocatedCount ?? 0);
  assert.equal(unallocated.totalPaidFen, summary.unallocatedPaidFen ?? 0);
  scopesChecked++;
}
const national = summarize(snapshot, registry, query);
assert.equal(national.totalCount! + info.excludedCount, info.inputCount);
assert.equal(national.totalPaidFen! + info.excludedPaidFen, info.sourcePaidFen);
for (const claim of snapshot.claims) {
  assert(Object.keys(claim).every(key => ['id', 'type', 'activityType', 'caseNarrative', 'reportedOn', 'paidFen', 'provinceCode', 'cityCode', 'districtCode'].includes(key)));
  assert.match(claim.id, /^CASE-[0-9a-f-]{36}$/);
  assert(!claim.occurredOn);
}
const report = { checkedAt: new Date().toISOString(), version: info.version, scopesChecked, sourceCount: info.inputCount, excludedCount: info.excludedCount,
  includedCount: national.totalCount, mappedCount: national.totalCount! - (national.unallocatedCount ?? 0), unknownCount: national.unallocatedCount,
  sourceAmount: info.sourcePaidFen / 100, excludedAmount: info.excludedPaidFen / 100, includedAmount: national.totalPaidFen! / 100,
  mappedAmount: (national.totalPaidFen! - (national.unallocatedPaidFen ?? 0)) / 100, unknownAmount: (national.unallocatedPaidFen ?? 0) / 100,
  result: '逐层件数、金额、未分配明细、源总账及公开字段白名单检查通过' };
writeFileSync('data/private/verification.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
