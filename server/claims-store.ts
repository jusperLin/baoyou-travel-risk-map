import { PGlite } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CLAIM_TYPES, IMPORTED_CLAIM_TYPES, type Claim, type ClaimType, type DatasetInfo, type Registry, type Snapshot } from '../shared/types.js';
import { createLocationResolver } from './locations.js';
import type { SqlServerClaimsDatabase } from './sqlserver-claims-db.js';

export const DEFAULT_CLAIMS_DB = path.resolve('data/private/claims-pg');
export const CLAIMS_PIPELINE_VERSION = 'claims-map-2026-11-23.1';
export const LEGACY_MANUAL_REVIEW_PIPELINE_VERSIONS = new Set(['claims-map-2026-11-20.1']);
export const CLAIMS_AUTO_RELEASE_DEFINITION = '按接口 ClaimMoney 字段定义的单一金额汇总';
export const CLAIMS_AUTO_RELEASE_SAFE_ISSUES = new Set([
  '案件类型缺失',
  '案件类型未映射，保留为未分类',
  '下级地区未明确，仅保留已知省份',
  '旧地名或错字映射待复核',
  '地区无法唯一匹配，需补上级地区',
  '出险地点缺失，不能推定境内',
  '行政区划代码不存在',
  '地区名称与代码冲突',
]);

export function isClaimsAutoReleaseSafeIssue(issue: string): boolean {
  return CLAIMS_AUTO_RELEASE_SAFE_ISSUES.has(issue);
}

export function getUnsafeClaimsAutoReleaseIssues(issues: string[]): string[] {
  return [...new Set(issues.filter(issue => !isClaimsAutoReleaseSafeIssue(issue)))];
}
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}, '日期无效');
const rowSchema = z.object({ sourceRow: z.number().int().positive(), sourceId: z.string().min(1), typeRaw: z.string(), activityRaw: z.string().optional(), narrativeRaw: z.string().optional(), locationRaw: z.string(), occurredAt: z.string().datetime({ offset: true }).optional(), reportedAt: z.string().datetime({ local: true }).optional(), closedAt: isoDate.optional(), closedWindowStart: isoDate.optional(), closedWindowEndExclusive: isoDate.optional(), approvedLocationCode: z.string().regex(/^\d{6}$/).optional(), approvedType: z.string().optional(), reviewInheritance: z.object({ batchVersion: z.string().regex(/^[a-f0-9]{64}$/), locationReviewer: z.string().optional(), locationChangeReference: z.string().optional(), typeReviewer: z.string().optional(), typeChangeReference: z.string().optional() }).optional(), amountMinor: z.number().int().safe(), estimatedMinor: z.number().int().safe().default(0), adcode: z.string().regex(/^\d{6}$/).optional() });
const inputSchema = z.object({ fileSha256: z.string().regex(/^[a-f0-9]{64}$/), sourceName: z.string(), sourceSystem: z.string().trim().min(1).max(128).default('travel-claims'), sheet: z.string(), hiddenCount: z.number().int(), summaryRowCount: z.number().int(), dateBasis: z.enum(['reported', 'closed']).default('reported'), dateRange: z.object({ start: isoDate, end: isoDate }).optional(), amountBasis: z.enum(['estimated-plus-actual', 'claim-money']).default('estimated-plus-actual'), amountDefinition: z.string().trim().min(1).optional(), approvalReference: z.string().trim().min(1).optional(), rows: z.array(rowSchema).min(1) }).superRefine((input, context) => {
  if (input.dateBasis === 'closed' && !input.dateRange) {
    context.addIssue({ code: 'custom', path: ['dateRange'], message: '结案时间批次必须记录上游查询区间。' });
  }
  if (input.dateRange && input.dateRange.start > input.dateRange.end) {
    context.addIssue({ code: 'custom', path: ['dateRange'], message: '批次日期范围无效。' });
  }
  input.rows.forEach((row, index) => {
    const hasClosedWindow = row.closedWindowStart !== undefined || row.closedWindowEndExclusive !== undefined;
    if (hasClosedWindow && (input.dateBasis !== 'closed' || !input.dateRange || !row.closedWindowStart || !row.closedWindowEndExclusive
      || row.closedWindowStart < input.dateRange.start || row.closedWindowEndExclusive > input.dateRange.end
      || row.closedWindowStart >= row.closedWindowEndExclusive)) {
      context.addIssue({ code: 'custom', path: ['rows', index], message: '结案查询区间必须成对提供且为有效的左闭右开区间。' });
    }
  });
  if (input.amountBasis === 'claim-money' && !input.approvalReference) {
    context.addIssue({ code: 'custom', path: ['approvalReference'], message: '公司理赔接口数据批次必须记录获批的数据测试引用。' });
  }
  if (input.dateBasis === 'reported') input.rows.forEach((row, index) => {
    if (!row.reportedAt) context.addIssue({ code: 'custom', path: ['rows', index, 'reportedAt'], message: '报案时间批次缺少报案时间。' });
  });
});
export type ImportInput = z.input<typeof inputSchema>;
export type ImportAudit = DatasetInfo & { importedBy?: string; approvalReference?: string; pipelineVersion: string; hiddenCount: number; summaryRowCount: number; includedPaidFen: number; unknownCount: number; unknownPaidFen: number; byLocationLevel: Record<string, number>; issues: { sourceRow: number; reasons: string[] }[]; notes: string[] };

export async function openClaimsDb(directory = DEFAULT_CLAIMS_DB) {
  if (directory !== 'memory://') mkdirSync(directory, { recursive: true });
  const db = new PGlite(directory);
  await db.exec(readFileSync(new URL('./claims-schema.sql', import.meta.url), 'utf8'));
  return db;
}

type ClaimsStoreDatabase = PGlite | SqlServerClaimsDatabase;
const isSqlServerDatabase = (db: ClaimsStoreDatabase): db is SqlServerClaimsDatabase => 'dialect' in db && db.dialect === 'sqlserver';
const offsetDate = (value: string, days: number) => new Date(Date.parse(`${value}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const dateOnly = (value: Date | string) => value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);

export type ClaimsReleaseMode = 'manual' | 'automatic';

export async function importClaims(db: ClaimsStoreDatabase, raw: unknown, registry: Registry, options: { activate?: boolean } = {}): Promise<ImportAudit> {
  const input = inputSchema.parse(raw);
  const activate = options.activate ?? true;
  const registryVersion = createHash('sha256').update(JSON.stringify(registry)).digest('hex');
  const version = createHash('sha256').update(JSON.stringify([CLAIMS_PIPELINE_VERSION, input.sourceSystem, input.fileSha256,
    registryVersion, input.dateBasis, input.dateRange?.start, input.dateRange?.end, input.amountBasis, input.amountDefinition])).digest('hex');
  const existing = isSqlServerDatabase(db)
    ? await db.query<{ audit: ImportAudit }>('SELECT audit_json AS audit FROM dbo.claim_import_batch WHERE id = $1', [version])
    : await db.query<{ audit: ImportAudit }>('SELECT audit FROM claim_import_batch WHERE id = $1', [version]);
  if (existing.rows.length) {
    if (activate) await db.transaction(async tx => {
      if (isSqlServerDatabase(db)) {
        await tx.query('SELECT singleton FROM dbo.claim_operation_lock WITH (UPDLOCK,HOLDLOCK) WHERE singleton=1');
        await tx.query('UPDATE dbo.claim_current_batch SET batch_id=$1 WHERE singleton=1', [version]);
        if (!(await tx.query('SELECT singleton FROM dbo.claim_current_batch WHERE singleton=1')).rows.length) {
          await tx.query('INSERT dbo.claim_current_batch(singleton,batch_id) VALUES(1,$1)', [version]);
        }
      } else {
        await tx.query('SELECT singleton FROM claim_operation_lock WHERE singleton = 1 FOR UPDATE');
        await tx.query('INSERT INTO claim_current_batch VALUES (1, $1) ON CONFLICT (singleton) DO UPDATE SET batch_id = EXCLUDED.batch_id', [version]);
      }
    });
    return existing.rows[0].audit;
  }
  if (new Set(input.rows.map(r => r.sourceId)).size !== input.rows.length) throw new Error('案件编号重复，需先核实案件/责任/付款粒度；当前批次未发布');
  const identityKey = (sourceId: string) => `${input.sourceSystem}\u0000${sourceId}`;
  const identities = new Map((await db.query<{ source_system: string; source_id: string; display_id: string }>(
    isSqlServerDatabase(db)
      ? 'SELECT source_system, source_id, display_id FROM dbo.claim_identity'
      : 'SELECT source_system, source_id, display_id FROM claim_identity',
  )).rows.map(r => [`${r.source_system}\u0000${r.source_id}`, r.display_id]));
  const knownIdentityKeys = new Set(identities.keys());
  const createdIdentityKeys = new Set<string>();
  const resolve = createLocationResolver(registry);
  const records: { sourceRow: number; sourceId: string; sourceSystem: string; scope: string; sourceData: unknown; issues: string[]; claim?: Claim }[] = [];
  const byLocationLevel: Record<string, number> = {};
  const knownTypes = new Set<string>([...CLAIM_TYPES, ...IMPORTED_CLAIM_TYPES]);
  for (const row of input.rows) {
    if (row.approvedType && !knownTypes.has(row.approvedType)) throw new Error(`第 ${row.sourceRow} 行复核继承类型不在批准字典中。`);
    const place = resolve(row.locationRaw, row.approvedLocationCode || row.adcode);
    const issues: string[] = place.issue ? [place.issue] : [];
    const effectiveType = row.approvedType || row.typeRaw;
    if (!effectiveType) issues.push('案件类型缺失');
    else if (!knownTypes.has(effectiveType)) issues.push('案件类型未映射，保留为未分类');
    const amountMinor = input.amountBasis === 'claim-money' ? row.amountMinor : row.amountMinor + row.estimatedMinor;
    if (!Number.isSafeInteger(amountMinor)) throw new Error(`第 ${row.sourceRow} 行金额超出安全整数范围`);
    const id = identities.get(identityKey(row.sourceId)) || `CASE-${randomUUID()}`;
    if (!knownIdentityKeys.has(identityKey(row.sourceId))) createdIdentityKeys.add(identityKey(row.sourceId));
    identities.set(identityKey(row.sourceId), id);
    knownIdentityKeys.add(identityKey(row.sourceId));
    const claim: Claim = { id, type: (knownTypes.has(effectiveType) ? effectiveType : '类型未明确') as ClaimType, paidFen: amountMinor,
      ...(row.occurredAt ? { occurredOn: row.occurredAt } : {}), ...(row.reportedAt ? { reportedOn: row.reportedAt.slice(0, 10) } : {}), ...(row.closedAt ? { closedOn: row.closedAt } : {}),
      ...(row.closedWindowStart ? { closedWindowStart: row.closedWindowStart } : {}), ...(row.closedWindowEndExclusive ? { closedWindowEndExclusive: row.closedWindowEndExclusive } : {}),
      activityType: row.activityRaw || '', caseNarrative: row.narrativeRaw || '',
      ...(place.provinceCode ? { provinceCode: place.provinceCode } : {}), ...(place.cityCode ? { cityCode: place.cityCode } : {}), ...(place.districtCode ? { districtCode: place.districtCode } : {}) };
    const included = place.scope !== 'excluded';
    if (included) {
      const level = place.districtCode ? 'district' : place.cityCode ? 'city' : place.provinceCode ? 'province' : 'unknown';
      byLocationLevel[level] = (byLocationLevel[level] || 0) + 1;
    }
    const sourceData = { ...row, normalizedAmountMinor: amountMinor, locationMethod: place.method } as Record<string, unknown>;
    if (input.dateBasis === 'reported') delete sourceData.closedAt;
    records.push({ sourceRow: row.sourceRow, sourceId: row.sourceId, sourceSystem: input.sourceSystem, scope: place.scope, sourceData, issues, ...(included ? { claim } : {}) });
  }
  const included = records.filter(r => r.claim);
  const excludedRows = input.rows.filter((_, i) => !records[i].claim);
  const unknown = included.filter(r => !r.claim!.provinceCode);
  const sum = (values: number[]) => { const total = values.reduce((a, b) => a + b, 0); if (!Number.isSafeInteger(total)) throw new Error('累计金额超出安全整数范围'); return total; };
  const dates = included.map(r => input.dateBasis === 'closed' ? r.claim!.closedOn : r.claim!.reportedOn).filter((date): date is string => !!date).sort();
  const earliestDate = input.dateBasis === 'closed' ? input.dateRange!.start : dates[0];
  const latestDate = input.dateBasis === 'closed' ? offsetDate(input.dateRange!.end, -1) : dates.at(-1);
  if (!included.length || !earliestDate || !latestDate) throw new Error('没有可导入的境内候选记录或有效统计日期，当前批次未发布');
  const importedAt = new Date().toISOString();
  const importer = await db.query<{ principal: string }>(isSqlServerDatabase(db) ? 'SELECT SUSER_SNAME() AS principal' : 'SELECT session_user AS principal');
  const rowAmount = (row: z.infer<typeof rowSchema>) => input.amountBasis === 'claim-money' ? row.amountMinor : row.amountMinor + row.estimatedMinor;
  const sourceAmounts = input.rows.map(rowAmount);
  const excludedAmount = sum(input.rows.map((row, i) => records[i].claim ? 0 : rowAmount(row)));
  const amountDefinition = input.amountDefinition || (input.amountBasis === 'claim-money' ? 'ClaimMoney' : '预估理赔金额 + 理赔金额');
  const audit: ImportAudit = { mode: 'pilot', version, importedAt, earliestDate, latestDate, dateBasis: input.dateBasis, amountBasis: input.amountBasis, amountCurrency: 'CNY', amountUnit: '元', amountDefinition,
    importedBy: importer.rows[0]?.principal, ...(input.approvalReference ? { approvalReference: input.approvalReference } : {}), pipelineVersion: CLAIMS_PIPELINE_VERSION,
    inputCount: input.rows.length, includedCount: included.length, excludedCount: excludedRows.length, excludedPaidFen: excludedAmount, sourcePaidFen: sum(sourceAmounts), registryVersion,
    includedPaidFen: sum(included.map(r => r.claim!.paidFen)), unknownCount: unknown.length, unknownPaidFen: sum(unknown.map(r => r.claim!.paidFen)),
    hiddenCount: input.hiddenCount, summaryRowCount: input.summaryRowCount, byLocationLevel,
    issueCount: records.filter(r => r.issues.length).length, issues: records.filter(r => r.issues.length).map(r => ({ sourceRow: r.sourceRow, reasons: r.issues })),
    notes: [input.amountBasis === 'claim-money' ? '金额取自单一 ClaimMoney 字段；币种人民币、单位元；零金额案件仍计件。' : '展示金额为预估理赔金额与理赔金额之和，币种人民币、单位元；零金额案件仍计件。', '仅内地地图；境外及港澳台不进入地图。地点缺失保留为范围未确认，不推定境内。', input.dateBasis === 'closed' ? '统计期间按上游结案时间查询区间。接口响应未提供逐条结案时间时，案件级结案日期留空；不使用出险时间或查询窗口推断。' : '按报案日期统计。', '中文地点按当前项目行政区划字典匹配，无法唯一匹配的记录保留待核实。'] };
  if (audit.inputCount !== audit.includedCount + audit.excludedCount || audit.sourcePaidFen !== audit.includedPaidFen + audit.excludedPaidFen) throw new Error('导入对账失败，当前批次未发布');
  await db.transaction(async tx => {
    if (isSqlServerDatabase(db)) {
      if (activate) await tx.query('SELECT singleton FROM dbo.claim_operation_lock WITH (UPDLOCK,HOLDLOCK) WHERE singleton=1');
      await tx.query('INSERT dbo.claim_import_batch(id,file_sha256,source_name,imported_at,audit_json) VALUES($1,$2,$3,$4,$5)', [version, input.fileSha256, input.sourceName, importedAt, JSON.stringify(audit)]);
      for (const record of records) {
        const key = identityKey(record.sourceId);
        if (createdIdentityKeys.has(key)) {
          await tx.query(`IF NOT EXISTS(SELECT 1 FROM dbo.claim_identity WITH (UPDLOCK,HOLDLOCK) WHERE source_system=$1 AND source_id=$2)
            INSERT dbo.claim_identity(source_system,source_id,display_id) VALUES($1,$2,$3)`, [record.sourceSystem, record.sourceId, identities.get(key)]);
        }
        await tx.query('INSERT dbo.claim_source_record(batch_id,source_row,source_id,source_system,scope,source_data_json,issues_json) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [version, record.sourceRow, record.sourceId, record.sourceSystem, record.scope, JSON.stringify(record.sourceData), JSON.stringify(record.issues)]);
        if (record.claim) {
          const { closedWindowStart, closedWindowEndExclusive, ...publicRecord } = record.claim;
          await tx.query(`INSERT dbo.claim_case(batch_id,display_id,occurred_at,reported_on,closed_on,closed_window_start,closed_window_end_exclusive,province_code,city_code,district_code,claim_type,amount_minor,public_record_json)
            VALUES($1,$2,CONVERT(datetime2(0),LEFT($3,19),126),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [version, record.claim.id, record.claim.occurredOn || null, record.claim.reportedOn || null, record.claim.closedOn || null,
            closedWindowStart || null, closedWindowEndExclusive || null, record.claim.provinceCode || null, record.claim.cityCode || null, record.claim.districtCode || null, record.claim.type, record.claim.paidFen, JSON.stringify(publicRecord)]);
        }
      }
      if (activate) {
        await tx.query('UPDATE dbo.claim_current_batch SET batch_id=$1 WHERE singleton=1', [version]);
        if (!(await tx.query('SELECT singleton FROM dbo.claim_current_batch WHERE singleton=1')).rows.length) {
          await tx.query('INSERT dbo.claim_current_batch(singleton,batch_id) VALUES(1,$1)', [version]);
        }
      }
    } else {
      if (activate) await tx.query('SELECT singleton FROM claim_operation_lock WHERE singleton = 1 FOR UPDATE');
      await tx.query('INSERT INTO claim_import_batch VALUES ($1, $2, $3, $4, $5)', [version, input.fileSha256, input.sourceName, importedAt, JSON.stringify(audit)]);
      await tx.query(`INSERT INTO claim_identity(source_system, source_id, display_id) SELECT x."sourceSystem", x."sourceId", x."displayId" FROM jsonb_to_recordset($1::jsonb) AS x("sourceSystem" text, "sourceId" text, "displayId" text) ON CONFLICT (source_system, source_id) DO NOTHING`, [JSON.stringify(records.map(r => ({ sourceSystem: input.sourceSystem, sourceId: r.sourceId, displayId: identities.get(identityKey(r.sourceId)) })))]);
      await tx.query(`INSERT INTO claim_source_record(batch_id, source_row, source_id, source_system, scope, source_data, issues) SELECT $1, x."sourceRow", x."sourceId", x."sourceSystem", x.scope, x."sourceData", x.issues FROM jsonb_to_recordset($2::jsonb) AS x("sourceRow" integer, "sourceId" text, "sourceSystem" text, scope text, "sourceData" jsonb, issues jsonb)`, [version, JSON.stringify(records)]);
      await tx.query(`INSERT INTO claim_case(batch_id, display_id, occurred_at, reported_on, closed_on, closed_window_start, closed_window_end_exclusive, province_code, city_code, district_code, claim_type, amount_minor, public_record)
        SELECT $1, x.id, x."occurredOn"::timestamptz, x."reportedOn"::date, x."closedOn"::date, x."closedWindowStart"::date, x."closedWindowEndExclusive"::date,
          x."provinceCode", x."cityCode", x."districtCode", x.type, x."paidFen", (to_jsonb(x) - 'closedWindowStart' - 'closedWindowEndExclusive')
          FROM jsonb_to_recordset($2::jsonb) AS x(id text, "occurredOn" text, "reportedOn" text, "closedOn" text, "closedWindowStart" text, "closedWindowEndExclusive" text,
            "provinceCode" text, "cityCode" text, "districtCode" text, type text, "activityType" text, "caseNarrative" text, "paidFen" bigint)`, [version, JSON.stringify(included.map(r => r.claim))]);
      if (activate) await tx.query('INSERT INTO claim_current_batch VALUES (1, $1) ON CONFLICT (singleton) DO UPDATE SET batch_id = EXCLUDED.batch_id', [version]);
    }
  });
  return audit;
}

export type AmountMetricApproval = { reference: string; currency: string; unit: string; definition: string };

export async function activateClaimsBatch(db: ClaimsStoreDatabase, version: string, actor: string, changeReference: string, amountApproval?: AmountMetricApproval, unresolvedAcknowledged = false, releaseMode: ClaimsReleaseMode = 'manual') {
  if (!actor.trim() || !changeReference.trim()) throw new Error('激活批次必须记录操作人和变更依据');
  if (!['manual', 'automatic'].includes(releaseMode)) throw new Error('批次发布模式无效。');
  if (releaseMode === 'automatic' && !amountApproval) throw new Error('自动发布必须具备金额批准记录。');
  if (amountApproval && (!amountApproval.reference.trim() || !/^[A-Z]{3}$/.test(amountApproval.currency)
    || !amountApproval.unit.trim() || !amountApproval.definition.trim())) throw new Error('金额指标批准必须包含批准单号、三位币种代码、单位和业务定义');
  return db.transaction(async tx => {
    const batch = await tx.query<{ id: string; audit: ImportAudit }>(isSqlServerDatabase(db)
      ? 'SELECT id,audit_json AS audit FROM dbo.claim_import_batch WHERE id=$1'
      : 'SELECT id,audit FROM claim_import_batch WHERE id = $1', [version]);
    if (!batch.rows.length) throw new Error('目标数据批次不存在');
    if (!batch.rows[0].audit.importedBy) throw new Error('批次缺少导入数据库身份；请重新导入后再发布。');
    if (batch.rows[0].audit.pipelineVersion !== CLAIMS_PIPELINE_VERSION
      && !(releaseMode === 'manual' && LEGACY_MANUAL_REVIEW_PIPELINE_VERSIONS.has(batch.rows[0].audit.pipelineVersion))) {
      throw new Error('批次处理版本过旧；请使用当前流程重新导入。');
    }
    if (releaseMode === 'automatic' && (amountApproval!.currency !== batch.rows[0].audit.amountCurrency
      || amountApproval!.unit.trim() !== batch.rows[0].audit.amountUnit
      || amountApproval!.definition.trim() !== batch.rows[0].audit.amountDefinition)) {
      throw new Error('自动发布金额批准口径必须与批次来源定义完全一致。');
    }
    if (batch.rows[0].audit.importedBy === actor.trim()) throw new Error('发布人必须与导入数据库身份分离。');
    await tx.query(isSqlServerDatabase(db)
      ? 'SELECT singleton FROM dbo.claim_operation_lock WITH (UPDLOCK,HOLDLOCK) WHERE singleton=1'
      : 'SELECT singleton FROM claim_operation_lock WHERE singleton = 1 FOR UPDATE');
    const prior = await tx.query<{ batch_id: string }>(isSqlServerDatabase(db)
      ? 'SELECT batch_id FROM dbo.claim_current_batch WITH (UPDLOCK,HOLDLOCK) WHERE singleton=1'
      : 'SELECT batch_id FROM claim_current_batch WHERE singleton = 1');
    const previous = prior.rows[0]?.batch_id || null;
    const unresolved = await tx.query<{ source_row: number; issue_text: string; resolution: string }>(isSqlServerDatabase(db)
      ? `SELECT s.source_row,issue.value AS issue_text,COALESCE((SELECT TOP(1) d.resolution FROM dbo.claim_review_decision d
          WHERE d.batch_id=s.batch_id AND d.source_row=s.source_row AND d.issue_index=TRY_CONVERT(int,issue.[key]) ORDER BY d.id DESC),N'unresolved') AS resolution
        FROM dbo.claim_source_record s CROSS APPLY OPENJSON(s.issues_json) issue WHERE s.batch_id=$1`
      : `SELECT s.source_row,issue.issue_text,COALESCE((SELECT d.resolution FROM claim_review_decision d
          WHERE d.batch_id=s.batch_id AND d.source_row=s.source_row AND d.issue_index=issue.issue_index-1 ORDER BY d.id DESC LIMIT 1),'unresolved') AS resolution
        FROM claim_source_record s CROSS JOIN LATERAL jsonb_array_elements_text(s.issues) WITH ORDINALITY issue(issue_text,issue_index) WHERE s.batch_id=$1`, [version]);
    const unresolvedIssues = unresolved.rows.filter(row => row.resolution !== 'location' && row.resolution !== 'type');
    const unresolvedCount = new Set(unresolvedIssues.map(row => row.source_row)).size;
    if (releaseMode === 'automatic' && getUnsafeClaimsAutoReleaseIssues(unresolvedIssues.map(row => row.issue_text)).length > 0) {
      throw new Error('自动发布批次含未列入安全规则的问题。');
    }
    if (releaseMode === 'manual' && unresolvedCount > 0 && !unresolvedAcknowledged) throw new Error('批次仍有待核实记录；必须先完成复核或明确确认保留未核实记录');
    const acceptedUnresolved = releaseMode === 'automatic' ? unresolvedCount > 0 : unresolvedAcknowledged;
    const sameReviewer = await tx.query(isSqlServerDatabase(db)
      ? 'SELECT TOP(1) 1 AS found FROM dbo.claim_review_decision WHERE batch_id=$1 AND reviewer=$2'
      : 'SELECT 1 FROM claim_review_decision WHERE batch_id = $1 AND reviewer = $2 LIMIT 1', [version, actor.trim()]);
    if (sameReviewer.rows.length) throw new Error('发布人与该批次问题复核人必须使用不同数据库登录身份。');
    const checksumRows = await tx.query<{ source_row: number; source_system: string; source_id: string; scope: string; source_data: unknown; issues: unknown; display_id: string | null; occurred_at: string | null; reported_on: string | null; closed_on: string | null; closed_window_start: string | null; closed_window_end_exclusive: string | null; province_code: string | null; city_code: string | null; district_code: string | null; claim_type: string | null; amount_minor: string | null }>(
        `SELECT s.source_row, s.source_system, s.source_id, s.scope, ${isSqlServerDatabase(db) ? 's.source_data_json AS source_data, s.issues_json AS issues' : 's.source_data, s.issues'},
              c.display_id, c.occurred_at, c.reported_on, c.closed_on, c.closed_window_start, c.closed_window_end_exclusive, c.province_code, c.city_code, c.district_code, c.claim_type, c.amount_minor
          FROM ${isSqlServerDatabase(db) ? 'dbo.claim_source_record' : 'claim_source_record'} s LEFT JOIN ${isSqlServerDatabase(db) ? 'dbo.claim_identity' : 'claim_identity'} i ON i.source_system = s.source_system AND i.source_id = s.source_id
          LEFT JOIN ${isSqlServerDatabase(db) ? 'dbo.claim_case' : 'claim_case'} c ON c.batch_id = s.batch_id AND c.display_id = i.display_id
        WHERE s.batch_id = $1 ORDER BY s.source_row`, [version],
    );
    const checksum = createHash('sha256').update(JSON.stringify(checksumRows.rows)).digest('hex');
    const existingRelease = await tx.query<{ batch_checksum: string | null; release_mode: ClaimsReleaseMode; amount_metric_approved: boolean; amount_metric_approval_reference: string | null; amount_metric_currency: string | null; amount_metric_unit: string | null; amount_metric_definition: string | null; unresolved_count: number; unresolved_acknowledged: boolean }>(
      isSqlServerDatabase(db)
      ? 'SELECT batch_checksum,release_mode,amount_metric_approved,amount_metric_approval_reference,amount_metric_currency,amount_metric_unit,amount_metric_definition,unresolved_count,unresolved_acknowledged FROM dbo.claim_batch_release WITH (UPDLOCK,HOLDLOCK) WHERE batch_id=$1'
        : 'SELECT batch_checksum, release_mode, amount_metric_approved, amount_metric_approval_reference, amount_metric_currency, amount_metric_unit, amount_metric_definition, unresolved_count, unresolved_acknowledged FROM claim_batch_release WHERE batch_id = $1 FOR UPDATE', [version],
    );
    if (existingRelease.rows.length) {
      const previousRelease = existingRelease.rows[0];
      if (previousRelease.batch_checksum !== checksum) throw new Error('已复核批次内容发生变化；请重新导入为新版本后复核发布。');
      if (previousRelease.release_mode !== releaseMode) throw new Error('批次既有发布方式不可更改。');
      if (previousRelease.amount_metric_approved !== !!amountApproval
        || previousRelease.amount_metric_approval_reference !== (amountApproval?.reference.trim() || null)
        || previousRelease.amount_metric_currency !== (amountApproval?.currency || null)
        || previousRelease.amount_metric_unit !== (amountApproval?.unit.trim() || null)
        || previousRelease.amount_metric_definition !== (amountApproval?.definition.trim() || null)) {
        throw new Error('已发布批次的金额口径不可覆盖；请建立新批次并重新审批。');
      }
      if (previousRelease.unresolved_count !== unresolvedCount || previousRelease.unresolved_acknowledged !== acceptedUnresolved) {
        throw new Error('已发布批次的未核实确认不可覆盖；请按原审批记录重新激活。');
      }
    } else {
      await tx.query(
        `INSERT INTO ${isSqlServerDatabase(db) ? 'dbo.claim_batch_release' : 'claim_batch_release'}(batch_id, reviewed_by, release_mode, change_reference, reviewed_at, amount_metric_approved, amount_metric_approval_reference, amount_metric_currency, amount_metric_unit, amount_metric_definition, unresolved_count, unresolved_acknowledged, batch_checksum) VALUES ($1, $2, $3, $4, ${isSqlServerDatabase(db) ? 'SYSUTCDATETIME()' : 'now()'}, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [version, releaseMode === 'manual' ? actor.trim() : null, releaseMode, changeReference.trim(), !!amountApproval, amountApproval?.reference.trim() || null, amountApproval?.currency || null, amountApproval?.unit.trim() || null, amountApproval?.definition.trim() || null, unresolvedCount, acceptedUnresolved, checksum],
      );
    }
    if (isSqlServerDatabase(db)) {
      await tx.query('UPDATE dbo.claim_current_batch SET batch_id=$1 WHERE singleton=1', [version]);
      if (!(await tx.query('SELECT singleton FROM dbo.claim_current_batch WHERE singleton=1')).rows.length) await tx.query('INSERT dbo.claim_current_batch(singleton,batch_id) VALUES(1,$1)', [version]);
    } else await tx.query('INSERT INTO claim_current_batch VALUES (1, $1) ON CONFLICT (singleton) DO UPDATE SET batch_id = EXCLUDED.batch_id', [version]);
    await tx.query(`INSERT INTO ${isSqlServerDatabase(db) ? 'dbo.claim_batch_activation' : 'claim_batch_activation'}(previous_batch_id, batch_id, action, actor, change_reference, unresolved_count, unresolved_acknowledged) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [previous, version, 'activate', actor.trim(), changeReference.trim(), unresolvedCount, acceptedUnresolved]);
    return { previous, current: version };
  });
}

export async function rollbackClaimsBatch(db: ClaimsStoreDatabase, version: string, actor: string, changeReference: string) {
  if (!actor.trim() || !changeReference.trim()) throw new Error('回滚批次必须记录操作人和变更依据');
  return db.transaction(async tx => {
    const released = await tx.query<{ batch_id: string }>(isSqlServerDatabase(db)
      ? 'SELECT batch_id FROM dbo.claim_batch_release WHERE batch_id=$1'
      : 'SELECT batch_id FROM claim_batch_release WHERE batch_id = $1', [version]);
    if (!released.rows.length) throw new Error('目标版本从未通过复核激活，不能回滚到该版本');
    await tx.query(isSqlServerDatabase(db)
      ? 'SELECT singleton FROM dbo.claim_operation_lock WITH (UPDLOCK,HOLDLOCK) WHERE singleton=1'
      : 'SELECT singleton FROM claim_operation_lock WHERE singleton = 1 FOR UPDATE');
    const prior = await tx.query<{ batch_id: string }>(isSqlServerDatabase(db)
      ? 'SELECT batch_id FROM dbo.claim_current_batch WITH (UPDLOCK,HOLDLOCK) WHERE singleton=1'
      : 'SELECT batch_id FROM claim_current_batch WHERE singleton = 1');
    const previous = prior.rows[0]?.batch_id || null;
    if (isSqlServerDatabase(db)) {
      await tx.query('UPDATE dbo.claim_current_batch SET batch_id=$1 WHERE singleton=1', [version]);
      if (!(await tx.query('SELECT singleton FROM dbo.claim_current_batch WHERE singleton=1')).rows.length) await tx.query('INSERT dbo.claim_current_batch(singleton,batch_id) VALUES(1,$1)', [version]);
    } else await tx.query('INSERT INTO claim_current_batch VALUES (1, $1) ON CONFLICT (singleton) DO UPDATE SET batch_id = EXCLUDED.batch_id', [version]);
    await tx.query(`INSERT INTO ${isSqlServerDatabase(db) ? 'dbo.claim_batch_activation' : 'claim_batch_activation'}(previous_batch_id, batch_id, action, actor, change_reference) VALUES ($1, $2, $3, $4, $5)`,
      [previous, version, 'rollback', actor.trim(), changeReference.trim()]);
    return { previous, current: version };
  });
}


export async function loadClaimsSnapshot(directory = DEFAULT_CLAIMS_DB, options: { requireReleased?: boolean; previewLatestStaged?: boolean } = {}): Promise<Snapshot> {
  const db = await openClaimsDb(directory);
  try { return await loadClaimsSnapshotFromDatabase(db, options); }
  finally { await db.close(); }
}

export async function loadClaimsSnapshotFromDatabase(db: ClaimsStoreDatabase, options: { requireReleased?: boolean; previewLatestStaged?: boolean } = {}): Promise<Snapshot> {
  const releaseJoin = options.requireReleased ? (isSqlServerDatabase(db)
    ? ' JOIN dbo.claim_batch_release released ON released.batch_id=b.id'
    : ' JOIN claim_batch_release released ON released.batch_id=b.id') : '';
  let batches = options.previewLatestStaged
    ? await db.query<{ audit: ImportAudit }>(isSqlServerDatabase(db)
      ? `SELECT TOP(1) b.audit_json AS audit FROM dbo.claim_import_batch b
         LEFT JOIN dbo.claim_batch_release r ON r.batch_id=b.id WHERE r.batch_id IS NULL
         ORDER BY TRY_CONVERT(datetime2(3), JSON_VALUE(b.audit_json,'$.importedAt')) DESC,b.id DESC`
      : `SELECT b.audit FROM claim_import_batch b
         LEFT JOIN claim_batch_release r ON r.batch_id=b.id WHERE r.batch_id IS NULL
         ORDER BY b.imported_at DESC,b.id DESC LIMIT 1`)
    : { rows: [] as { audit: ImportAudit }[], rowCount: 0 };
  const previewOnly = batches.rows.length > 0;
  if (!batches.rows.length) {
    batches = await db.query<{ audit: ImportAudit }>(isSqlServerDatabase(db)
      ? `SELECT b.audit_json AS audit FROM dbo.claim_import_batch b JOIN dbo.claim_current_batch c ON c.batch_id=b.id${releaseJoin}`
      : `SELECT b.audit FROM claim_import_batch b JOIN claim_current_batch c ON c.batch_id = b.id${releaseJoin}`);
  }
  if (!batches.rows.length) throw new Error('尚无有效理赔批次，请先运行 claims:stage');
  const audit = typeof batches.rows[0].audit === 'string' ? JSON.parse(batches.rows[0].audit) as ImportAudit : batches.rows[0].audit;
  const occurredOnLocalExpression = isSqlServerDatabase(db)
    ? 'CONVERT(varchar(19),occurred_at,126)'
    : `to_char(occurred_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD"T"HH24:MI:SS')`;
  const rows = await db.query<{ public_record: Record<string, unknown>; occurred_on_local: string | null; closed_window_start: string | null; closed_window_end_exclusive: string | null }>(isSqlServerDatabase(db)
    ? `SELECT public_record_json AS public_record,${occurredOnLocalExpression} AS occurred_on_local,closed_window_start,closed_window_end_exclusive FROM dbo.claim_case WHERE batch_id=$1 ORDER BY display_id`
    : `SELECT public_record,${occurredOnLocalExpression} AS occurred_on_local,closed_window_start,closed_window_end_exclusive FROM claim_case WHERE batch_id = $1 ORDER BY display_id`, [audit.version]);
  const claims: Claim[] = rows.rows.map(({ public_record: r, occurred_on_local, closed_window_start, closed_window_end_exclusive }) => ({ id: String(r.id), type: r.type as ClaimType, paidFen: Number(r.paidFen), activityType: String(r.activityType || ''), caseNarrative: String(r.caseNarrative || ''),
    ...(r.occurredOn ? { occurredOn: String(r.occurredOn) } : occurred_on_local ? { occurredOn: `${occurred_on_local}+08:00` } : {}),
    ...(r.reportedOn ? { reportedOn: String(r.reportedOn) } : {}), ...(r.closedOn ? { closedOn: String(r.closedOn) } : {}),
    ...(closed_window_start && closed_window_end_exclusive ? { closedWindowStart: dateOnly(closed_window_start), closedWindowEndExclusive: dateOnly(closed_window_end_exclusive) } : {}),
    ...(r.provinceCode ? { provinceCode: String(r.provinceCode) } : {}), ...(r.cityCode ? { cityCode: String(r.cityCode) } : {}), ...(r.districtCode ? { districtCode: String(r.districtCode) } : {}) }));
  const { mode, version, importedAt, earliestDate, latestDate, dateBasis, amountBasis, amountCurrency, amountUnit, amountDefinition, inputCount, includedCount, excludedCount, excludedPaidFen, sourcePaidFen, registryVersion, issueCount } = audit;
  const dateLabel = dateBasis === 'closed' ? '按结案时间' : '按报案日期';
  return { updatedAt: importedAt, source: `公司旅行理赔 · 本地脱敏验证数据（${dateLabel}）`, claims, claimTypes: [...new Set(claims.map(c => c.type))].sort(),
    dataset: { mode, version, importedAt, earliestDate, latestDate, dateBasis, amountBasis, amountCurrency, amountUnit, amountDefinition, inputCount, includedCount, excludedCount, excludedPaidFen, sourcePaidFen, registryVersion, issueCount,
      ...(previewOnly ? { previewOnly: true } : {}) } };
}
