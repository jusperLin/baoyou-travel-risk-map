import '../server/load-local-env.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolveClaimsDataEnvironment } from '../server/claims-database-config.js';
import { normalizeClaimsApiResponse } from '../server/claims-api-response.js';
import { registry } from '../server/data.js';
import { importClaims } from '../server/claims-store.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';

const [responsePath, start, end] = process.argv.slice(2);
if (!responsePath || !start || !end) {
  throw new Error('用法：npm run claims:stage-api-response -- <安全位置的响应 JSON> <开始日期 YYYY-MM-DD> <结束日期 YYYY-MM-DD>');
}
const target = resolveClaimsDataEnvironment();
if (target.environment !== 'test') throw new Error('公司 API 响应暂存命令只允许写入 SQL Server 测试数据库。');
const classification = process.env.CLAIMS_TEST_DATA_CLASSIFICATION?.trim();
if (classification !== 'synthetic' && classification !== 'approved-real') {
  throw new Error('必须设置 CLAIMS_TEST_DATA_CLASSIFICATION=synthetic 或 approved-real。');
}
const approvalReference = process.env.CLAIMS_TEST_DATA_APPROVAL_REF?.trim();
if (!approvalReference) throw new Error('暂存测试 API 批次前必须配置该次联调的 CLAIMS_TEST_DATA_APPROVAL_REF。');
const bytes = readFileSync(responsePath);
const normalized = normalizeClaimsApiResponse(JSON.parse(bytes.toString('utf8')), { start, end });
if (!normalized) {
  console.log(JSON.stringify({ environment: target.environment, database: process.env.CLAIMS_TEST_SQLSERVER_DATABASE, totalCount: 0, staged: false }));
  process.exit(0);
}

const input = {
  ...normalized,
  fileSha256: createHash('sha256').update(bytes).digest('hex'),
  sourceSystem: process.env.CLAIMS_SOURCE_SYSTEM?.trim() || 'travel-claims-test-api',
  approvalReference: [classification, approvalReference].filter(Boolean).join(':'),
};
const database = await openSqlServerClaimsDb('importer');
try {
  const batch = await importClaims(database, input, registry, { activate: false });
  console.log(JSON.stringify({ environment: target.environment, database: process.env.CLAIMS_TEST_SQLSERVER_DATABASE, version: batch.version,
    inputCount: batch.inputCount, includedCount: batch.includedCount, excludedCount: batch.excludedCount,
    issueCount: batch.issueCount, staged: true, activated: false }, null, 2));
} finally {
  await database.close();
}
