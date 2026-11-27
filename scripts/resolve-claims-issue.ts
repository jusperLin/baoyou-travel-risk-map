import '../server/load-local-env.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';
import { registry } from '../server/data.js';
import { CLAIM_TYPES, IMPORTED_CLAIM_TYPES } from '../shared/types.js';
import { stableIssueKey, unresolvedIssueIndexes, validateIssueResolution } from '../server/review-issues.js';
import { CLAIMS_PIPELINE_VERSION, LEGACY_MANUAL_REVIEW_PIPELINE_VERSIONS } from '../server/claims-store.js';

const [version, sourceRowText, issueIndexText, expectedIssueKey, resolution, targetArgument, reviewerArgument, changeArgument, rationaleArgument] = process.argv.slice(2);
const sourceRow = Number(sourceRowText), issueIndex = Number(issueIndexText);
const reviewer = reviewerArgument?.trim(), changeReference = changeArgument?.trim(), rationale = rationaleArgument?.trim();
const targetValue = targetArgument === '-' ? '' : targetArgument;
if (!version || !/^[a-f0-9]{64}$/.test(version) || !Number.isInteger(sourceRow) || sourceRow < 1 || !Number.isInteger(issueIndex) || issueIndex < 0
  || !/^[a-f0-9]{64}$/.test(expectedIssueKey || '') || !['location', 'type', 'unresolved'].includes(resolution)
  || !reviewer || reviewer.length > 128 || !changeReference || changeReference.length > 128 || !rationale || rationale.length > 1000
  || (resolution !== 'unresolved' && !targetValue)) {
  throw new Error('用法：npm run claims:resolve -- <版本> <来源行号> <问题序号> <问题指纹> location|type|unresolved <行政区代码或标准类型或-> <复核人> <变更单号> <处理依据>');
}
const db = await openSqlServerClaimsDb('reviewer');
try {
  const result = await db.transaction(async tx => {
    const principal = await tx.query<{ principal: string }>('SELECT SUSER_SNAME() AS principal');
    if (principal.rows[0]?.principal !== reviewer) throw new Error('复核人必须与当前 SQL Server 数据库身份一致。');
    await tx.query('SELECT singleton FROM dbo.claim_operation_lock WITH (UPDLOCK,HOLDLOCK) WHERE singleton=1');
    const active = await tx.query<{ batch_id: string }>('SELECT batch_id FROM dbo.claim_current_batch WHERE singleton=1');
    if (active.rows[0]?.batch_id === version) throw new Error('已激活批次不可直接修改；请创建新批次并复核后重新发布。');
    const batch = await tx.query<{ audit: { importedBy?: string; pipelineVersion?: string } }>('SELECT audit_json AS audit FROM dbo.claim_import_batch WHERE id = $1', [version]);
    if (!batch.rows.length) throw new Error('目标数据批次不存在。');
    const pipelineVersion = batch.rows[0].audit.pipelineVersion;
    if (pipelineVersion !== CLAIMS_PIPELINE_VERSION
      && (!pipelineVersion || !LEGACY_MANUAL_REVIEW_PIPELINE_VERSIONS.has(pipelineVersion))) throw new Error('批次处理版本过旧；请使用当前流程重新导入。');
    if (batch.rows[0].audit.importedBy && batch.rows[0].audit.importedBy === reviewer) throw new Error('数据导入人与复核人必须使用不同数据库登录身份。');
    const released = await tx.query('SELECT 1 FROM dbo.claim_batch_release WHERE batch_id = $1', [version]);
    if (released.rows.length) throw new Error('已复核发布的批次不可修改；请创建新批次后复核发布。');
    const selected = await tx.query<{ source_id: string; source_system: string; scope: string; source_data: Record<string, unknown>; issues: string[] | string }>(
      'SELECT source_id, source_system, scope, source_data_json AS source_data, issues_json AS issues FROM dbo.claim_source_record WHERE batch_id = $1 AND source_row = $2',
      [version, sourceRow],
    );
    const record = selected.rows[0];
    if (!record) throw new Error('批次来源行不存在。');
    const issues = typeof record.issues === 'string' ? JSON.parse(record.issues) as string[] : record.issues;
    const issue = issues[issueIndex];
    if (!issue || stableIssueKey(version, sourceRow, issues, issueIndex) !== expectedIssueKey) throw new Error('问题指纹与当前复核项不一致，请重新导出复核队列。');
    const identity = await tx.query<{ display_id: string }>('SELECT display_id FROM dbo.claim_identity WHERE source_system = $1 AND source_id = $2', [record.source_system, record.source_id]);
    const displayId = identity.rows[0]?.display_id;
    const included = record.scope !== 'excluded';
    if (!included && resolution !== 'unresolved') throw new Error('被排除的境外记录不进入地图修正。');
    if (included && !displayId && resolution !== 'unresolved') throw new Error('该记录未纳入地图数据，不能执行定位或类型修正。');
    validateIssueResolution(issue, resolution as 'location' | 'type' | 'unresolved');

    let provinceCode: string | null = null, cityCode: string | null = null, districtCode: string | null = null;
    if (resolution === 'location') {
      const region = [...registry.provinces, ...registry.cities, ...registry.districts].find(item => item.adcode === targetValue);
      if (!region || ['710000', '810000', '820000'].includes(region.provinceCode)) throw new Error('行政区划代码不存在或超出中国大陆范围。');
      provinceCode = region.provinceCode;
      cityCode = region.level === 'city' ? region.adcode : region.cityCode || null;
      districtCode = region.level === 'district' ? region.adcode : null;
      const updated = await tx.query(
        `UPDATE dbo.claim_case SET province_code=$1,city_code=$2,district_code=$3,
           public_record_json=JSON_MODIFY(JSON_MODIFY(JSON_MODIFY(public_record_json,'$.provinceCode',$1),'$.cityCode',$2),'$.districtCode',$3)
         OUTPUT INSERTED.display_id WHERE batch_id=$4 AND display_id=$5`,
        [provinceCode, cityCode, districtCode, version, displayId],
      );
      if (updated.rows.length !== 1) throw new Error('地点修正未命中且仅命中一条案件记录。');
    }
    if (resolution === 'type') {
      if (![...CLAIM_TYPES, ...IMPORTED_CLAIM_TYPES].includes(targetValue as never)) throw new Error('案件类型不在批准的类型字典中。');
      const updated = await tx.query('UPDATE dbo.claim_case SET claim_type=$1,public_record_json=JSON_MODIFY(public_record_json,\'$.type\',$1) OUTPUT INSERTED.display_id WHERE batch_id=$2 AND display_id=$3',
        [targetValue, version, displayId]);
      if (updated.rows.length !== 1) throw new Error('类型修正未命中且仅命中一条案件记录。');
    }
    await tx.query(
      'INSERT INTO dbo.claim_review_decision(batch_id,source_row,issue_index,issue_key,issue_text,resolution,target_value,reviewer,change_reference,rationale) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [version, sourceRow, issueIndex, expectedIssueKey, issue, resolution, resolution === 'unresolved' ? null : targetValue, reviewer, changeReference, rationale],
    );
    const decisions = await tx.query<{ issue_key: string | null; resolution: 'location' | 'type' | 'unresolved' }>(
      'SELECT issue_key,resolution FROM dbo.claim_review_decision WHERE batch_id=$1 AND source_row=$2 ORDER BY id', [version, sourceRow]);
    const remainingIssueCount = unresolvedIssueIndexes(version, sourceRow, issues, decisions.rows).length;
    return { version, sourceRow, issueIndex, issueKey: expectedIssueKey, resolution, remainingIssueCount,
      ...(resolution === 'location' ? { provinceCode, cityCode, districtCode } : {}) };
  });
  console.log(JSON.stringify(result, null, 2));
} finally { await db.close(); }
