import { PGlite } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CLAIM_TYPES, IMPORTED_CLAIM_TYPES, type Claim, type ClaimType, type DatasetInfo, type Registry, type Snapshot } from '../shared/types.js';
import { createLocationResolver } from './locations.js';

export const DEFAULT_CLAIMS_DB = path.resolve('data/private/claims-pg');
export const CLAIMS_PIPELINE_VERSION = 'commercial-2026-10-26.1';
const rowSchema = z.object({ sourceRow: z.number().int().positive(), sourceId: z.string().min(1), product: z.string().min(1), plan: z.string(), typeRaw: z.string(), statusRaw: z.string(), reason: z.string(), activity: z.string(), locationRaw: z.string(), reportedAt: z.string().datetime({ local: true }), closedAt: z.string().nullable(), amountMinor: z.number().int().safe(), estimatedMinor: z.number().int().safe(), adcode: z.string().regex(/^\d{6}$/).optional() });
const inputSchema = z.object({ fileSha256: z.string().regex(/^[a-f0-9]{64}$/), sourceName: z.string(), sourceSystem: z.string().trim().min(1).max(128).default('travel-claims'), sheet: z.string(), hiddenCount: z.number().int(), summaryRowCount: z.number().int(), rows: z.array(rowSchema).min(1) });
export type ImportInput = z.input<typeof inputSchema>;
export type ImportAudit = DatasetInfo & { importedBy?: string; pipelineVersion: string; hiddenCount: number; summaryRowCount: number; includedPaidFen: number; unknownCount: number; unknownPaidFen: number; byLocationLevel: Record<string, number>; byStatus: Record<string, number>; issues: { sourceRow: number; reasons: string[] }[]; notes: string[] };

export async function openClaimsDb(directory = DEFAULT_CLAIMS_DB) {
  if (directory !== 'memory://') mkdirSync(directory, { recursive: true });
  const db = new PGlite(directory);
  await db.exec(readFileSync(new URL('./claims-schema.sql', import.meta.url), 'utf8'));
  return db;
}

export async function importClaims(db: PGlite, raw: unknown, registry: Registry, options: { activate?: boolean } = {}): Promise<ImportAudit> {
  const input = inputSchema.parse(raw);
  const activate = options.activate ?? true;
  const registryVersion = createHash('sha256').update(JSON.stringify(registry)).digest('hex');
  const version = createHash('sha256').update(`${CLAIMS_PIPELINE_VERSION}:${input.sourceSystem}:${input.fileSha256}:${registryVersion}`).digest('hex');
  const existing = await db.query<{ audit: ImportAudit }>('SELECT audit FROM claim_import_batch WHERE id = $1', [version]);
  if (existing.rows.length) {
    if (activate) await db.transaction(async tx => {
      await tx.query('SELECT singleton FROM claim_operation_lock WHERE singleton = 1 FOR UPDATE');
      await tx.query('INSERT INTO claim_current_batch VALUES (1, $1) ON CONFLICT (singleton) DO UPDATE SET batch_id = EXCLUDED.batch_id', [version]);
    });
    return existing.rows[0].audit;
  }
  if (new Set(input.rows.map(r => r.sourceId)).size !== input.rows.length) throw new Error('案件编号重复，需先核实案件/责任/付款粒度；当前批次未发布');
  const identityKey = (sourceId: string) => `${input.sourceSystem}\u0000${sourceId}`;
  const identities = new Map((await db.query<{ source_system: string; source_id: string; display_id: string }>('SELECT source_system, source_id, display_id FROM claim_identity')).rows.map(r => [`${r.source_system}\u0000${r.source_id}`, r.display_id]));
  const resolve = createLocationResolver(registry);
  const records: { sourceRow: number; sourceId: string; sourceSystem: string; scope: string; sourceData: unknown; issues: string[]; claim?: Claim }[] = [];
  const byLocationLevel: Record<string, number> = {}, byStatus: Record<string, number> = {};
  const knownTypes = new Set<string>([...CLAIM_TYPES, ...IMPORTED_CLAIM_TYPES]);
  for (const row of input.rows) {
    const place = resolve(row.locationRaw, row.adcode);
    const issues: string[] = place.issue ? [place.issue] : [];
    if (!row.typeRaw) issues.push('案件类型缺失');
    else if (!knownTypes.has(row.typeRaw)) issues.push('案件类型未映射，保留为未分类');
    if (row.closedAt && row.closedAt < row.reportedAt) issues.push('结案时间早于报案时间，需核实日期精度');
    if ((row.statusRaw.trim() === '已结案' && row.amountMinor === 0) || (row.statusRaw.trim() !== '已结案' && row.amountMinor > 0)) issues.push('状态与金额关系待核实，保留原值');
    if (place.scope === 'mainland' && row.activity === '境外出游') issues.push('活动类型与出险地点口径待核实');
    const id = identities.get(identityKey(row.sourceId)) || `CASE-${randomUUID()}`;
    identities.set(identityKey(row.sourceId), id);
    const claim: Claim = { id, type: (knownTypes.has(row.typeRaw) ? row.typeRaw : '类型未明确') as ClaimType, reportedOn: row.reportedAt.slice(0, 10), paidFen: row.amountMinor,
      ...(place.provinceCode ? { provinceCode: place.provinceCode } : {}), ...(place.cityCode ? { cityCode: place.cityCode } : {}), ...(place.districtCode ? { districtCode: place.districtCode } : {}) };
    const included = place.scope !== 'excluded';
    if (included) {
      const level = place.districtCode ? 'district' : place.cityCode ? 'city' : place.provinceCode ? 'province' : 'unknown';
      byLocationLevel[level] = (byLocationLevel[level] || 0) + 1;
      byStatus[row.statusRaw] = (byStatus[row.statusRaw] || 0) + 1;
    }
    records.push({ sourceRow: row.sourceRow, sourceId: row.sourceId, sourceSystem: input.sourceSystem, scope: place.scope, sourceData: { ...row, locationMethod: place.method }, issues, ...(included ? { claim } : {}) });
  }
  const included = records.filter(r => r.claim);
  const excludedRows = input.rows.filter((_, i) => !records[i].claim);
  const unknown = included.filter(r => !r.claim!.provinceCode);
  const sum = (values: number[]) => { const total = values.reduce((a, b) => a + b, 0); if (!Number.isSafeInteger(total)) throw new Error('累计金额超出安全整数范围'); return total; };
  const dates = included.map(r => r.claim!.reportedOn!).sort();
  if (!dates.length) throw new Error('没有可导入的境内候选记录，当前批次未发布');
  const importedAt = new Date().toISOString();
  const importer = await db.query<{ principal: string }>('SELECT session_user AS principal');
  const audit: ImportAudit = { mode: 'pilot', version, importedAt, earliestDate: dates[0], latestDate: dates.at(-1)!, dateBasis: 'reported', amountBasis: 'source-unconfirmed',
    importedBy: importer.rows[0]?.principal, pipelineVersion: CLAIMS_PIPELINE_VERSION,
    inputCount: input.rows.length, includedCount: included.length, excludedCount: excludedRows.length, excludedPaidFen: sum(excludedRows.map(r => r.amountMinor)), sourcePaidFen: sum(input.rows.map(r => r.amountMinor)), registryVersion,
    includedPaidFen: sum(included.map(r => r.claim!.paidFen)), unknownCount: unknown.length, unknownPaidFen: sum(unknown.map(r => r.claim!.paidFen)),
    hiddenCount: input.hiddenCount, summaryRowCount: input.summaryRowCount, byLocationLevel, byStatus,
    issueCount: records.filter(r => r.issues.length).length, issues: records.filter(r => r.issues.length).map(r => ({ sourceRow: r.sourceRow, reasons: r.issues })),
    notes: ['全表导入（含隐藏行），去除合计行；状态原文保留，不按状态排除。', '仅内地地图；境外及港澳台不进入地图。地点缺失保留为范围未确认，不推定境内。', '按报案日期；源表金额单位、币种、实付定义待确认，整数以原表数值的百分之一存储。', '产品按用户提供的旅行业务批次接收，产品编码及归类仍待业务确认。'] };
  if (audit.inputCount !== audit.includedCount + audit.excludedCount || audit.sourcePaidFen !== audit.includedPaidFen + audit.excludedPaidFen) throw new Error('导入对账失败，当前批次未发布');
  await db.transaction(async tx => {
    if (activate) await tx.query('SELECT singleton FROM claim_operation_lock WHERE singleton = 1 FOR UPDATE');
    await tx.query('INSERT INTO claim_import_batch VALUES ($1, $2, $3, $4, $5)', [version, input.fileSha256, input.sourceName, importedAt, JSON.stringify(audit)]);
    await tx.query(`INSERT INTO claim_identity(source_system, source_id, display_id) SELECT x."sourceSystem", x."sourceId", x."displayId" FROM jsonb_to_recordset($1::jsonb) AS x("sourceSystem" text, "sourceId" text, "displayId" text) ON CONFLICT (source_system, source_id) DO NOTHING`, [JSON.stringify(records.map(r => ({ sourceSystem: input.sourceSystem, sourceId: r.sourceId, displayId: identities.get(identityKey(r.sourceId)) })))]);
    await tx.query(`INSERT INTO claim_source_record(batch_id, source_row, source_id, source_system, scope, source_data, issues) SELECT $1, x."sourceRow", x."sourceId", x."sourceSystem", x.scope, x."sourceData", x.issues FROM jsonb_to_recordset($2::jsonb) AS x("sourceRow" integer, "sourceId" text, "sourceSystem" text, scope text, "sourceData" jsonb, issues jsonb)`, [version, JSON.stringify(records)]);
    await tx.query(`INSERT INTO claim_case SELECT $1, x.id, x."reportedOn"::date, x."provinceCode", x."cityCode", x."districtCode", x.type, x."paidFen", to_jsonb(x) FROM jsonb_to_recordset($2::jsonb) AS x(id text, "reportedOn" text, "provinceCode" text, "cityCode" text, "districtCode" text, type text, "paidFen" bigint)`, [version, JSON.stringify(included.map(r => r.claim))]);
    if (activate) await tx.query('INSERT INTO claim_current_batch VALUES (1, $1) ON CONFLICT (singleton) DO UPDATE SET batch_id = EXCLUDED.batch_id', [version]);
  });
  return audit;
}

export type AmountMetricApproval = { reference: string; currency: string; unit: string; definition: string };

export async function activateClaimsBatch(db: PGlite, version: string, actor: string, changeReference: string, amountApproval?: AmountMetricApproval, unresolvedAcknowledged = false) {
  if (!actor.trim() || !changeReference.trim()) throw new Error('激活批次必须记录操作人和变更依据');
  if (amountApproval && (!amountApproval.reference.trim() || !/^[A-Z]{3}$/.test(amountApproval.currency)
    || !amountApproval.unit.trim() || !amountApproval.definition.trim())) throw new Error('金额指标批准必须包含批准单号、三位币种代码、单位和业务定义');
  return db.transaction(async tx => {
    const batch = await tx.query<{ id: string; audit: ImportAudit }>('SELECT id, audit FROM claim_import_batch WHERE id = $1', [version]);
    if (!batch.rows.length) throw new Error('目标数据批次不存在');
    if (!batch.rows[0].audit.importedBy) throw new Error('批次缺少导入数据库身份；请重新导入后再发布。');
    if (batch.rows[0].audit.pipelineVersion !== CLAIMS_PIPELINE_VERSION) throw new Error('批次处理版本过旧；请使用当前流程重新导入。');
    if (batch.rows[0].audit.importedBy === actor.trim()) throw new Error('发布人必须与导入数据库身份分离。');
    await tx.query('SELECT singleton FROM claim_operation_lock WHERE singleton = 1 FOR UPDATE');
    const prior = await tx.query<{ batch_id: string }>('SELECT batch_id FROM claim_current_batch WHERE singleton = 1');
    const previous = prior.rows[0]?.batch_id || null;
    const unresolved = await tx.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM claim_source_record s
        WHERE s.batch_id = $1 AND EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(s.issues) WITH ORDINALITY issue(issue_text, issue_index)
           WHERE COALESCE((SELECT d.resolution FROM claim_review_decision d
                            WHERE d.batch_id = s.batch_id AND d.source_row = s.source_row AND d.issue_index = issue.issue_index - 1
                            ORDER BY d.id DESC LIMIT 1), 'unresolved') NOT IN ('location', 'type'))`, [version],
    );
    const unresolvedCount = Number(unresolved.rows[0]?.count || 0);
    if (unresolvedCount > 0 && !unresolvedAcknowledged) throw new Error('批次仍有待核实记录；必须先完成复核或明确确认保留未核实记录');
    const sameReviewer = await tx.query(
      'SELECT 1 FROM claim_review_decision WHERE batch_id = $1 AND reviewer = $2 LIMIT 1', [version, actor.trim()],
    );
    if (sameReviewer.rows.length) throw new Error('发布人与该批次问题复核人必须使用不同数据库登录身份。');
    const checksumRows = await tx.query<{ source_row: number; source_system: string; source_id: string; scope: string; source_data: unknown; issues: unknown; display_id: string | null; reported_on: string | null; province_code: string | null; city_code: string | null; district_code: string | null; claim_type: string | null; amount_minor: string | null }>(
      `SELECT s.source_row, s.source_system, s.source_id, s.scope, s.source_data, s.issues,
              c.display_id, c.reported_on, c.province_code, c.city_code, c.district_code, c.claim_type, c.amount_minor
         FROM claim_source_record s LEFT JOIN claim_identity i ON i.source_system = s.source_system AND i.source_id = s.source_id
         LEFT JOIN claim_case c ON c.batch_id = s.batch_id AND c.display_id = i.display_id
        WHERE s.batch_id = $1 ORDER BY s.source_row`, [version],
    );
    const checksum = createHash('sha256').update(JSON.stringify(checksumRows.rows)).digest('hex');
    const existingRelease = await tx.query<{ batch_checksum: string | null; amount_metric_approved: boolean; amount_metric_approval_reference: string | null; amount_metric_currency: string | null; amount_metric_unit: string | null; amount_metric_definition: string | null; unresolved_count: number; unresolved_acknowledged: boolean }>(
      'SELECT batch_checksum, amount_metric_approved, amount_metric_approval_reference, amount_metric_currency, amount_metric_unit, amount_metric_definition, unresolved_count, unresolved_acknowledged FROM claim_batch_release WHERE batch_id = $1 FOR UPDATE', [version],
    );
    if (existingRelease.rows.length) {
      const previousRelease = existingRelease.rows[0];
      if (previousRelease.batch_checksum !== checksum) throw new Error('已复核批次内容发生变化；请重新导入为新版本后复核发布。');
      if (previousRelease.amount_metric_approved !== !!amountApproval
        || previousRelease.amount_metric_approval_reference !== (amountApproval?.reference.trim() || null)
        || previousRelease.amount_metric_currency !== (amountApproval?.currency || null)
        || previousRelease.amount_metric_unit !== (amountApproval?.unit.trim() || null)
        || previousRelease.amount_metric_definition !== (amountApproval?.definition.trim() || null)) {
        throw new Error('已发布批次的金额口径不可覆盖；请建立新批次并重新审批。');
      }
      if (previousRelease.unresolved_count !== unresolvedCount || previousRelease.unresolved_acknowledged !== unresolvedAcknowledged) {
        throw new Error('已发布批次的未核实确认不可覆盖；请按原审批记录重新激活。');
      }
    } else {
      await tx.query(
        'INSERT INTO claim_batch_release(batch_id, reviewed_by, change_reference, reviewed_at, amount_metric_approved, amount_metric_approval_reference, amount_metric_currency, amount_metric_unit, amount_metric_definition, unresolved_count, unresolved_acknowledged, batch_checksum) VALUES ($1, $2, $3, now(), $4, $5, $6, $7, $8, $9, $10, $11)',
        [version, actor.trim(), changeReference.trim(), !!amountApproval, amountApproval?.reference.trim() || null, amountApproval?.currency || null, amountApproval?.unit.trim() || null, amountApproval?.definition.trim() || null, unresolvedCount, unresolvedAcknowledged, checksum],
      );
    }
    await tx.query('INSERT INTO claim_current_batch VALUES (1, $1) ON CONFLICT (singleton) DO UPDATE SET batch_id = EXCLUDED.batch_id', [version]);
    await tx.query('INSERT INTO claim_batch_activation(previous_batch_id, batch_id, action, actor, change_reference, unresolved_count, unresolved_acknowledged) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [previous, version, 'activate', actor.trim(), changeReference.trim(), unresolvedCount, unresolvedAcknowledged]);
    return { previous, current: version };
  });
}

export async function rollbackClaimsBatch(db: PGlite, version: string, actor: string, changeReference: string) {
  if (!actor.trim() || !changeReference.trim()) throw new Error('回滚批次必须记录操作人和变更依据');
  return db.transaction(async tx => {
    const released = await tx.query<{ batch_id: string }>('SELECT batch_id FROM claim_batch_release WHERE batch_id = $1', [version]);
    if (!released.rows.length) throw new Error('目标版本从未通过复核激活，不能回滚到该版本');
      await tx.query('SELECT singleton FROM claim_operation_lock WHERE singleton = 1 FOR UPDATE');
      const prior = await tx.query<{ batch_id: string }>('SELECT batch_id FROM claim_current_batch WHERE singleton = 1');
    const previous = prior.rows[0]?.batch_id || null;
    await tx.query('INSERT INTO claim_current_batch VALUES (1, $1) ON CONFLICT (singleton) DO UPDATE SET batch_id = EXCLUDED.batch_id', [version]);
    await tx.query('INSERT INTO claim_batch_activation(previous_batch_id, batch_id, action, actor, change_reference) VALUES ($1, $2, $3, $4, $5)',
      [previous, version, 'rollback', actor.trim(), changeReference.trim()]);
    return { previous, current: version };
  });
}


export async function loadClaimsSnapshot(directory = DEFAULT_CLAIMS_DB): Promise<Snapshot> {
  const db = await openClaimsDb(directory);
  try {
    const batches = await db.query<{ audit: ImportAudit }>('SELECT audit FROM claim_import_batch b JOIN claim_current_batch c ON c.batch_id = b.id');
    if (!batches.rows.length) throw new Error('尚无有效理赔批次，请先运行 claims:import');
    const audit = batches.rows[0].audit;
    const rows = await db.query<{ public_record: Record<string, unknown> }>('SELECT public_record FROM claim_case WHERE batch_id = $1 ORDER BY display_id', [audit.version]);
    // Explicit whitelist: source identifiers, statuses, products and source row references stay private.
    const claims: Claim[] = rows.rows.map(({ public_record: r }) => ({ id: String(r.id), reportedOn: String(r.reportedOn), type: r.type as ClaimType, paidFen: Number(r.paidFen),
      ...(r.provinceCode ? { provinceCode: String(r.provinceCode) } : {}), ...(r.cityCode ? { cityCode: String(r.cityCode) } : {}), ...(r.districtCode ? { districtCode: String(r.districtCode) } : {}) }));
    const { mode, version, importedAt, earliestDate, latestDate, dateBasis, amountBasis, inputCount, includedCount, excludedCount, excludedPaidFen, sourcePaidFen, registryVersion, issueCount } = audit;
    return { updatedAt: importedAt, source: '公司旅行理赔 · 本地脱敏验证数据（按报案日期）', claims, claimTypes: [...new Set(claims.map(c => c.type))].sort(),
      dataset: { mode, version, importedAt, earliestDate, latestDate, dateBasis, amountBasis, inputCount, includedCount, excludedCount, excludedPaidFen, sourcePaidFen, registryVersion, issueCount } };
  } finally { await db.close(); }
}
