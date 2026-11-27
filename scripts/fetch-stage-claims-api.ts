import '../server/load-local-env.js';
import { createHash } from 'node:crypto';
import { resolveClaimsDataEnvironment } from '../server/claims-database-config.js';
import { normalizeClaimsApiResponse } from '../server/claims-api-response.js';
import { createClaimsTestApiClient, splitClosedClaimsRange } from '../server/claims-test-api-client.js';
import { registry } from '../server/data.js';
import { importClaims } from '../server/claims-store.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';

const [start, end] = process.argv.slice(2);
if (!start || !end) throw new Error('用法：npm run claims:fetch-stage -- <开始日期 YYYY-MM-DD> <结束日期 YYYY-MM-DD>');

const target = resolveClaimsDataEnvironment();
if (target.environment !== 'test') throw new Error('实时理赔接口拉取仅允许写入 SQL Server 测试数据库。');
const classification = process.env.CLAIMS_TEST_API_DATA_CLASSIFICATION?.trim();
if (classification !== 'synthetic' && classification !== 'approved-real') {
  throw new Error('实时接口数据必须显式设置 CLAIMS_TEST_API_DATA_CLASSIFICATION=synthetic 或 approved-real。');
}
const approvalReference = process.env.CLAIMS_TEST_API_DATA_APPROVAL_REF?.trim();
if (!approvalReference) throw new Error('发起实时接口请求前必须配置 CLAIMS_TEST_API_DATA_APPROVAL_REF。');
const transportApprovalReference = process.env.CLAIMS_TEST_TRANSPORT_APPROVAL_REF?.trim();
if (process.env.CLAIMS_TEST_ALLOW_HTTP === 'true' && !transportApprovalReference) {
  throw new Error('启用文档中的 HTTP 传输前，必须记录公司确认的受控网络及 URL 日志脱敏依据 CLAIMS_TEST_TRANSPORT_APPROVAL_REF。');
}

const client = createClaimsTestApiClient();
const windows = splitClosedClaimsRange(start, end);
const rawBodies: string[] = [];
const rows: NonNullable<ReturnType<typeof normalizeClaimsApiResponse>>['rows'] = [];
let totalCount = 0;
for (const window of windows) {
  const { body, rawBody } = await client.fetchClosedClaims(window.start, window.end);
  const normalized = normalizeClaimsApiResponse(body, window);
  rawBodies.push(rawBody);
  if (!normalized) continue;
  totalCount += normalized.rows.length;
  rows.push(...normalized.rows.map((row, index) => ({ ...row, sourceRow: rows.length + index + 1 })));
}
if (!totalCount) {
  console.log(JSON.stringify({ environment: target.environment, database: process.env.CLAIMS_TEST_SQLSERVER_DATABASE, start, end, windows: windows.length, totalCount, staged: false }));
  process.exit(0);
}

const sourceIds = rows.map(row => row.sourceId);
if (new Set(sourceIds).size !== sourceIds.length) throw new Error('分段理赔接口响应含重复 ByReportNo；完整批次未生成。');

const input = {
  sourceName: 'company-claims-test-api',
  sheet: 'OData',
  hiddenCount: 0,
  summaryRowCount: 0,
  dateBasis: 'closed' as const,
  dateRange: { start, end },
  amountBasis: 'claim-money' as const,
  amountDefinition: 'ClaimMoney',
  rows,
  fileSha256: createHash('sha256').update(rawBodies.join('\n')).digest('hex'),
  sourceSystem: process.env.CLAIMS_SOURCE_SYSTEM?.trim() || 'travel-claims-test-api',
  approvalReference: [classification, approvalReference, transportApprovalReference].filter(Boolean).join(':'),
};
const database = await openSqlServerClaimsDb('importer');
try {
  const batch = await importClaims(database, input, registry, { activate: false });
  console.log(JSON.stringify({ environment: target.environment, database: process.env.CLAIMS_TEST_SQLSERVER_DATABASE, version: batch.version,
    start, end, windows: windows.length, totalCount,
    inputCount: batch.inputCount, includedCount: batch.includedCount, excludedCount: batch.excludedCount,
    issueCount: batch.issueCount, staged: true, activated: false }, null, 2));
} finally {
  await database.close();
}
