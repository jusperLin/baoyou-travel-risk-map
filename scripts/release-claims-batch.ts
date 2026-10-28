import { asPGliteCompatible, openPostgresClaimsDb } from '../server/postgres-claims-db.js';
import { claimsCliDatabaseUrl } from '../server/claims-cli-database-url.js';
import { activateClaimsBatch, rollbackClaimsBatch, type AmountMetricApproval } from '../server/claims-store.js';

const [action, version, actor, changeReference, ...flags] = process.argv.slice(2);
if (!['activate', 'rollback'].includes(action) || !version || !actor || !changeReference) {
  throw new Error('用法：npm run claims:release -- activate|rollback <批次版本> <复核人> <变更单号> [--ack-unresolved] [--amount <批准单号> <币种代码> <单位> <业务定义>]');
}
const unresolvedAcknowledged = flags.includes('--ack-unresolved');
const amountIndex = flags.indexOf('--amount');
const unknownFlags = flags.filter(value => value !== '--ack-unresolved' && value !== '--amount' && !(amountIndex >= 0 && flags.indexOf(value) > amountIndex));
if (unknownFlags.length) throw new Error('发布参数包含未识别的选项。');
const amountArgs = amountIndex >= 0 ? flags.slice(amountIndex + 1) : [];
if (amountIndex >= 0 && amountArgs.length !== 4) throw new Error('--amount 必须同时提供批准单号、币种代码、单位和业务定义。');
if (amountIndex >= 0 && flags.slice(0, amountIndex).some(value => value !== '--ack-unresolved')) throw new Error('发布选项顺序无效。');
const [approvalReference, currency, unit, definition] = amountArgs;
const connectionString = claimsCliDatabaseUrl('releaser');
const database = await openPostgresClaimsDb(connectionString, 1);
try {
  const principal = await database.pool.query<{ principal: string }>('SELECT session_user AS principal');
  if (principal.rows[0]?.principal !== actor.trim()) throw new Error('复核发布人必须与 PostgreSQL 登录身份一致。');
  const compatible = asPGliteCompatible(database);
const amountApproval: AmountMetricApproval | undefined = approvalReference ? { reference: approvalReference, currency, unit, definition } : undefined;
  const summary = await database.pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM claim_source_record s
      WHERE s.batch_id = $1 AND EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(s.issues) WITH ORDINALITY issue(issue_text, issue_index)
         WHERE COALESCE((SELECT d.resolution FROM claim_review_decision d
                          WHERE d.batch_id=s.batch_id AND d.source_row=s.source_row AND d.issue_index=issue.issue_index-1
                          ORDER BY d.id DESC LIMIT 1), 'unresolved') NOT IN ('location','type'))`, [version],
  );
  const unresolvedCount = Number(summary.rows[0]?.count || 0);
  const releaseCheck = await database.pool.query<{ unresolved_count: number; unresolved_acknowledged: boolean }>('SELECT unresolved_count, unresolved_acknowledged FROM claim_batch_release WHERE batch_id = $1', [version]);
  if (action === 'rollback' && !releaseCheck.rows.length) throw new Error('目标版本未通过复核发布，不能回滚到该版本。');
  const result = action === 'activate'
    ? await activateClaimsBatch(compatible, version, actor, changeReference, amountApproval, unresolvedAcknowledged)
    : await rollbackClaimsBatch(compatible, version, actor, changeReference);
  console.log(JSON.stringify({ action, ...result,
    unresolvedCount: action === 'activate' ? unresolvedCount : releaseCheck.rows[0].unresolved_count,
    unresolvedAcknowledged: action === 'activate' ? unresolvedAcknowledged : releaseCheck.rows[0].unresolved_acknowledged,
    amountMetricApproved: action === 'activate' && !!amountApproval, amountApproval: action === 'activate' ? amountApproval || null : null }, null, 2));
} finally { await database.close(); }
