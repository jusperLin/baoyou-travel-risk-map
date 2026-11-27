import '../server/load-local-env.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveClaimsDataEnvironment } from '../server/claims-database-config.js';
import { loadClaimsSnapshotFromDatabase } from '../server/claims-store.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';
import { registry, today } from '../server/data.js';
import { querySchema, summarize } from '../server/queries.js';

if (resolveClaimsDataEnvironment().environment !== 'test') {
  throw new Error('公开测试快照导出只允许从 TRM_Claims_Test 环境生成。');
}

const apiDatabase = await openSqlServerClaimsDb('api');
const pilotDatabase = await openSqlServerClaimsDb('pilot_api');
try {
  const permissions = await apiDatabase.query<{ raw_read: boolean; summary_exec: boolean }>(
    `SELECT CONVERT(bit,CASE WHEN IS_SRVROLEMEMBER('sysadmin')=1 OR IS_ROLEMEMBER('db_owner')=1
      OR HAS_PERMS_BY_NAME('dbo.claim_case','OBJECT','SELECT')=1
      OR HAS_PERMS_BY_NAME('dbo.claim_source_record','OBJECT','SELECT')=1
      OR HAS_PERMS_BY_NAME('dbo.claim_identity','OBJECT','SELECT')=1 THEN 1 ELSE 0 END) AS raw_read,
      CONVERT(bit,CASE WHEN HAS_PERMS_BY_NAME('dbo.claim_public_summary','OBJECT','EXECUTE')=1 THEN 1 ELSE 0 END) AS summary_exec`,
  );
  if (!permissions.rows[0] || permissions.rows[0].raw_read || !permissions.rows[0].summary_exec) {
    throw new Error('claims_api 最小权限检查失败，拒绝导出公开快照。');
  }

  const sourceSnapshot = await loadClaimsSnapshotFromDatabase(pilotDatabase, { requireReleased: true });
  const dataset = sourceSnapshot.dataset;
  if (!dataset || sourceSnapshot.claims.length !== dataset.includedCount || !sourceSnapshot.claims.length
    || sourceSnapshot.claims.some(claim => !claim.occurredOn)) {
    throw new Error('当前活动批次缺少完整逐案出险日期或案件数据，拒绝生成公开快照。');
  }
  const claims = sourceSnapshot.claims.map((claim, index) => {
    const regionName = registry.districts.find(region => region.adcode === claim.districtCode)?.name
      || registry.cities.find(region => region.adcode === claim.cityCode)?.name
      || registry.provinces.find(region => region.adcode === claim.provinceCode)?.name
      || '地区未匹配';
    return {
      id: `PUBLIC-${String(index + 1).padStart(4, '0')}`,
      provinceCode: claim.provinceCode,
      cityCode: claim.cityCode,
      districtCode: claim.districtCode,
      regionName,
      type: claim.type,
      activityType: claim.activityType || '',
      occurredOn: claim.occurredOn!.slice(0, 10),
      paidFen: claim.paidFen,
      ...(claim.closedOn ? { closedOn: claim.closedOn } : {}),
      ...(claim.closedWindowStart ? { closedWindowStart: claim.closedWindowStart } : {}),
      ...(claim.closedWindowEndExclusive ? { closedWindowEndExclusive: claim.closedWindowEndExclusive } : {}),
    };
  });
  const earliestDate = dataset.earliestDate;
  const latestDate = dataset.latestDate;
  const publicSnapshot = {
    updatedAt: sourceSnapshot.updatedAt,
    source: '经授权的测试批次',
    claims,
    dataset,
  };
  const query = querySchema.parse({ start: earliestDate, end: latestDate, type: 'all' });
  const countResult = summarize(publicSnapshot, registry, { ...query, metric: 'count' });
  const amountResult = summarize(publicSnapshot, registry, { ...query, metric: 'amount' });
  const publicMeta = {
    provinces: registry.provinces, cities: registry.cities, districts: registry.districts, claimTypes: sourceSnapshot.claimTypes,
      today, latestDate, mode: 'commercial' as const, publicTestData: true,
      features: { claimsDetails: true, weather: true, amountMetric: true },
      dataInfo: { version: dataset.version, importedAt: dataset.importedAt, earliestDate,
        dateBasis: dataset.dateBasis, amountBasis: dataset.amountBasis, amountCurrency: dataset.amountCurrency || 'CNY',
      amountUnit: dataset.amountUnit || '元', amountDefinition: dataset.amountDefinition || 'ClaimMoney' },
  };
  const output = path.resolve('functions/data/claims-public-snapshot.json');
  const snapshot = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    meta: publicMeta,
    claims,
    dataset,
    summaries: { count: countResult, amount: amountResult },
  };
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    output,
    mode: 'test-snapshot',
    version: dataset.version,
    periodStart: query.start,
    periodEnd: query.end,
    includedCount: dataset.includedCount,
    regionRows: countResult.regions.length,
    caseRowsExported: claims.length,
    fields: ['public sequence', 'region codes', 'claim type', 'activity type', 'occurrence date', 'amount'],
  }));
} finally {
  await Promise.all([apiDatabase.close(), pilotDatabase.close()]);
}
