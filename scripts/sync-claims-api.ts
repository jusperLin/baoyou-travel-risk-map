import '../server/load-local-env.js';
import { randomUUID } from 'node:crypto';
import { claimsDatabaseConfig, resolveClaimsDataEnvironment } from '../server/claims-database-config.js';
import { normalizeClaimsApiResponse } from '../server/claims-api-response.js';
import { createClaimsApiClient, splitClosedClaimsRange } from '../server/claims-test-api-client.js';
import { claimsSyncHoldReason, closedClaimsSyncBoundaries, inheritReviewedMappings, normalizeClaimsSyncStartTime, normalizedClaimsDigest, type ClaimsReviewDecision, type ClaimsReviewSource } from '../server/claims-sync.js';
import { acquireClaimsSyncLock } from '../server/claims-sync-lock.js';
import { writeClaimsSyncEvent, type ClaimsSyncEvent } from '../server/claims-sync-notifications.js';
import { CLAIMS_AUTO_RELEASE_DEFINITION, activateClaimsBatch, importClaims, type ImportAudit } from '../server/claims-store.js';
import { dateInShanghai, registry } from '../server/data.js';
import { openSqlServerClaimsDb, type SqlServerClaimsDatabase } from '../server/sqlserver-claims-db.js';

class ClaimsSyncError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new ClaimsSyncError('configuration_missing', `缺少必需本地配置 ${name}。`);
  return value;
}

function preflight(environment: 'test' | 'production') {
  const prefix = environment === 'test' ? 'CLAIMS_TEST' : 'CLAIMS_PRODUCTION';
  const classification = required(`${prefix}_API_DATA_CLASSIFICATION`);
  if (classification !== 'synthetic' && classification !== 'approved-real') {
    throw new ClaimsSyncError('configuration_invalid', `${prefix}_API_DATA_CLASSIFICATION 必须为 synthetic 或 approved-real。`);
  }
  const apiBaseUrl = environment === 'test' ? process.env.CLAIMS_TEST_API_BASE_URL?.trim() || 'http://agw-admin-test.51baoy.com'
    : required(`${prefix}_API_BASE_URL`);
  let apiUrl: URL;
  try { apiUrl = new URL(apiBaseUrl); } catch { throw new ClaimsSyncError('configuration_invalid', `${prefix}_API_BASE_URL 必须是有效的 API 根地址。`); }
  if (apiUrl.username || apiUrl.password || apiUrl.search || apiUrl.hash || apiUrl.pathname !== '/') {
    throw new ClaimsSyncError('configuration_invalid', `${prefix}_API_BASE_URL 只能包含主机，不得内嵌凭据、路径或查询参数。`);
  }
  const allowHttp = environment === 'test' && process.env.CLAIMS_TEST_ALLOW_HTTP === 'true';
  const transportApprovalReference = process.env[`${prefix}_TRANSPORT_APPROVAL_REF`]?.trim();
  if (apiUrl.protocol !== 'https:' && !(allowHttp && transportApprovalReference)) {
    throw new ClaimsSyncError('transport_blocked', '生产 API 必须使用 HTTPS；测试 HTTP 例外须有受控网络及日志脱敏批准。');
  }
  if (environment === 'production' && !transportApprovalReference) {
    throw new ClaimsSyncError('configuration_missing', `缺少必需环境变量 ${prefix}_TRANSPORT_APPROVAL_REF。`);
  }
  if (environment === 'production' && classification !== 'approved-real') {
    throw new ClaimsSyncError('configuration_invalid', '生产同步只允许获批的 approved-real 数据。');
  }
  const dataApprovalReference = required(`${prefix}_API_DATA_APPROVAL_REF`);
  const amountApprovalReference = required(`${prefix}_AMOUNT_APPROVAL_REF`);
  const cloudApprovalReference = environment === 'production' && classification === 'approved-real'
    ? required(`${prefix}_CLOUD_PROCESSING_APPROVAL_REF`) : undefined;
  return {
    apiBaseUrl,
    clientIdEnv: `${prefix}_API_CLIENT_ID`,
    clientSecretEnv: `${prefix}_API_CLIENT_SECRET`,
    allowHttp,
    transportApprovalEnv: `${prefix}_TRANSPORT_APPROVAL_REF`,
    sourceName: environment === 'test' ? 'company-claims-test-api' : 'company-claims-production-api',
    approvalReference: [classification, dataApprovalReference, cloudApprovalReference, transportApprovalReference].filter(Boolean).join(':'),
    sourceSystem: process.env.CLAIMS_SOURCE_SYSTEM?.trim() || `travel-claims-${environment}-api`,
    amountApprovalReference,
    syncStartDateEnv: `${prefix}_SYNC_START_DATE`,
  };
}

function safeNotify(event: ClaimsSyncEvent) {
  try { return writeClaimsSyncEvent(event); }
  catch { return undefined; }
}

function safeMessage(error: unknown) {
  const message = error instanceof Error ? error.message : '未知运行错误。';
  return message
    .replace(/https?:\/\/\S+/gi, '[URL 已省略]')
    .replace(/(client_secret|access_token|authorization|password|token)[=: ]+[^\s&;]+/gi, '$1=[已隐藏]');
}

async function getSyncStartTime(database: SqlServerClaimsDatabase, activeAudit: ImportAudit | undefined, sourceName: string, syncStartDateEnv: string) {
  const configured = process.env[syncStartDateEnv]?.trim();
  const existing = await database.query<{ earliest_date: string | null }>(`SELECT CONVERT(char(10),MIN(TRY_CONVERT(date,JSON_VALUE(audit_json,'$.earliestDate'))),23) AS earliest_date
    FROM dbo.claim_import_batch WHERE source_name=$1 AND JSON_VALUE(audit_json,'$.dateBasis')=N'closed'`, [sourceName]);
  const databaseEarliest = existing.rows[0]?.earliest_date || activeAudit?.earliestDate;
  const start = configured || databaseEarliest;
  if (!start) throw new ClaimsSyncError('baseline_missing', `数据库尚无公司 API 历史批次；请先配置经批准的 ${syncStartDateEnv}。`);
  const normalizedStart = normalizeClaimsSyncStartTime(start);
  if (!normalizedStart) {
    throw new ClaimsSyncError('baseline_invalid', `${syncStartDateEnv} 必须为有效 YYYY-MM-DD 或 YYYY-MM-DD HH:mm:ss。`);
  }
  const startDate = normalizedStart.slice(0, 10);
  if (databaseEarliest && startDate > databaseEarliest) {
    throw new ClaimsSyncError('baseline_would_truncate', '同步基准日晚于数据库已保存历史起点；为保护全历史数据，本次未发起接口请求。');
  }
  if (activeAudit && startDate > activeAudit.earliestDate) {
    throw new ClaimsSyncError('baseline_would_truncate', '同步基准日晚于当前活动批次起点；为保护全历史数据，本次未发起接口请求。');
  }
  return normalizedStart;
}

async function currentActiveBatch(database: SqlServerClaimsDatabase, sourceName: string, sourceSystem: string) {
  const result = await database.query<{ batch_id: string; source_name: string; file_sha256: string; audit: ImportAudit }>(`SELECT b.id AS batch_id,b.source_name,b.file_sha256,b.audit_json AS audit
    FROM dbo.claim_current_batch c JOIN dbo.claim_import_batch b ON b.id=c.batch_id
    JOIN dbo.claim_batch_release r ON r.batch_id=b.id WHERE c.singleton=1`);
  if (!result.rows.length) return undefined;
  const active = result.rows[0];
  if (active.source_name !== sourceName) {
    throw new ClaimsSyncError('active_source_conflict', '当前活动批次不是公司结案 API 批次；自动同步拒绝覆盖。');
  }
  const sources = await database.query<{ source_system: string }>('SELECT DISTINCT source_system FROM dbo.claim_source_record WHERE batch_id=$1', [active.batch_id]);
  if (sources.rows.some(row => row.source_system !== sourceSystem)) {
    throw new ClaimsSyncError('active_source_conflict', '活动批次包含其他来源系统记录；自动同步拒绝丢弃或覆盖这些记录。');
  }
  const ids = await database.query<{ source_id: string }>('SELECT source_id FROM dbo.claim_source_record WHERE batch_id=$1 AND source_system=$2', [active.batch_id, sourceSystem]);
  return { ...active, sourceIds: new Set(ids.rows.map(row => row.source_id)) };
}

async function inheritActiveReviewMappings(batchId: string, rows: NonNullable<ReturnType<typeof normalizeClaimsApiResponse>>['rows']) {
  const reviewer = await openSqlServerClaimsDb('reviewer');
  try {
    const sourceRows = await reviewer.query<ClaimsReviewSource>(`SELECT s.source_row,s.source_id,s.source_data_json AS source_data,s.issues_json AS issues,
      c.province_code,c.city_code,c.district_code,c.claim_type FROM dbo.claim_source_record s
      LEFT JOIN dbo.claim_identity i ON i.source_system=s.source_system AND i.source_id=s.source_id
      LEFT JOIN dbo.claim_case c ON c.batch_id=s.batch_id AND c.display_id=i.display_id
      WHERE s.batch_id=$1 ORDER BY s.source_row`, [batchId]);
    const decisions = await reviewer.query<ClaimsReviewDecision>(`SELECT source_row,issue_index,resolution,reviewer,change_reference
      FROM dbo.claim_review_decision WHERE batch_id=$1 ORDER BY id`, [batchId]);
    return inheritReviewedMappings(rows, sourceRows.rows, decisions.rows, batchId);
  } finally { await reviewer.close(); }
}

async function run() {
  const runId = randomUUID();
  let releaseLock: (() => void) | undefined;
  let database: SqlServerClaimsDatabase | undefined;
  try {
    releaseLock = acquireClaimsSyncLock();
    const target = resolveClaimsDataEnvironment();
    const config = preflight(target.environment);
    database = await openSqlServerClaimsDb('importer');
    const reviewReader = await openSqlServerClaimsDb('reviewer');
    let active: Awaited<ReturnType<typeof currentActiveBatch>>;
    try { active = await currentActiveBatch(reviewReader, config.sourceName, config.sourceSystem); }
    finally { await reviewReader.close(); }
    const startTime = await getSyncStartTime(database, active?.audit, config.sourceName, config.syncStartDateEnv);
    const start = startTime.slice(0, 10);
    const endExclusive = dateInShanghai();
    if (start >= endExclusive) throw new ClaimsSyncError('date_range_empty', '同步基准日必须早于今日北京时间；没有完整结案日可拉取。');

    const windows = splitClosedClaimsRange(start, endExclusive, 30, closedClaimsSyncBoundaries(start, endExclusive));
    const client = createClaimsApiClient(process.env, fetch, {
      baseUrl: config.apiBaseUrl,
      clientIdEnv: config.clientIdEnv,
      clientSecretEnv: config.clientSecretEnv,
      allowHttp: config.allowHttp,
      transportApprovalEnv: config.transportApprovalEnv,
    });
    const rows: NonNullable<ReturnType<typeof normalizeClaimsApiResponse>>['rows'] = [];
    let sourceCount = 0;
    for (const [index, window] of windows.entries()) {
      const requestStart = index === 0 ? startTime : window.start;
      const response = await client.fetchClosedClaims(requestStart, window.end);
      const normalized = normalizeClaimsApiResponse(response.body, window);
      if (!normalized) continue;
      sourceCount += normalized.rows.length;
      rows.push(...normalized.rows.sort((a, b) => a.sourceId.localeCompare(b.sourceId)).map(row => ({ ...row, sourceRow: rows.length + 1 })));
    }
    if (sourceCount !== rows.length || new Set(rows.map(row => row.sourceId)).size !== rows.length) {
      throw new ClaimsSyncError('source_reconciliation_failed', '完整历史窗口记录数或跨窗口案件编号对账失败。');
    }
    if (!rows.length) {
      safeNotify({ runId, status: 'failed', code: 'empty_response' });
      console.error(JSON.stringify({ status: 'failed', code: 'empty_response', runId }));
      process.exitCode = 1;
      return;
    }

    if (active) await inheritActiveReviewMappings(active.batch_id, rows);
    const contentDigest = normalizedClaimsDigest(rows, endExclusive);
    const input = {
      sourceName: config.sourceName, sheet: 'OData', hiddenCount: 0, summaryRowCount: 0,
      dateBasis: 'closed' as const, dateRange: { start, end: endExclusive }, amountBasis: 'claim-money' as const,
      amountDefinition: CLAIMS_AUTO_RELEASE_DEFINITION, rows,
      fileSha256: contentDigest, sourceSystem: config.sourceSystem, approvalReference: config.approvalReference,
    };
    const batch = await importClaims(database, input, registry, { activate: false });
    const currentSourceIds = new Set(rows.map(row => row.sourceId));
    const removedSourceCount = active ? [...active.sourceIds].filter(id => !currentSourceIds.has(id)).length : 0;
    const failureReason = claimsSyncHoldReason(batch);
    if (failureReason) {
      safeNotify({ runId, status: 'failed', code: failureReason, version: batch.version, inputCount: batch.inputCount, includedCount: batch.includedCount,
        excludedCount: batch.excludedCount, removedSourceCount });
      console.error(JSON.stringify({ status: 'failed', code: failureReason, runId, version: batch.version, inputCount: batch.inputCount,
        includedCount: batch.includedCount, excludedCount: batch.excludedCount, removedSourceCount }));
      process.exitCode = 1;
      return;
    }
    if (active?.batch_id === batch.version) {
      safeNotify({ runId, status: 'unchanged', code: 'same_active_snapshot', version: batch.version, inputCount: batch.inputCount,
        includedCount: batch.includedCount, excludedCount: batch.excludedCount });
      console.log(JSON.stringify({ status: 'unchanged', runId, version: batch.version, windows: windows.length, inputCount: batch.inputCount }));
      return;
    }

    const releaser = await openSqlServerClaimsDb('releaser');
    try {
      const principal = await releaser.query<{ principal: string }>('SELECT SUSER_SNAME() AS principal');
      const actor = principal.rows[0]?.principal;
      if (!actor) throw new ClaimsSyncError('release_identity_missing', '自动发布账号无法解析当前数据库身份。');
      await activateClaimsBatch(releaser, batch.version, actor, `AUTO-SYNC-${endExclusive}-${batch.version.slice(0, 12)}`, {
        reference: config.amountApprovalReference, currency: 'CNY', unit: '元', definition: CLAIMS_AUTO_RELEASE_DEFINITION,
      }, false, 'automatic');
    } finally { await releaser.close(); }

    safeNotify({ runId, status: 'published', code: 'validated_snapshot_activated', version: batch.version, inputCount: batch.inputCount,
      includedCount: batch.includedCount, excludedCount: batch.excludedCount, removedSourceCount });
    console.log(JSON.stringify({ status: 'published', runId, version: batch.version, windows: windows.length, inputCount: batch.inputCount,
      includedCount: batch.includedCount, excludedCount: batch.excludedCount, removedSourceCount }));
  } catch (error) {
    const code = error instanceof ClaimsSyncError ? error.code : 'sync_failed';
    safeNotify({ runId, status: 'failed', code });
    console.error(JSON.stringify({ status: 'failed', runId, code, message: safeMessage(error) }));
    process.exitCode = 1;
  } finally {
    if (database) await database.close();
    releaseLock?.();
  }
}

await run();
