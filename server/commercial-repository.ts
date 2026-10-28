import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { CLAIM_TYPES, IMPORTED_CLAIM_TYPES, type ClaimType, type CommercialFeatures, type RegionStat, type Registry, type Summary } from '../shared/types.js';
import type { Query } from './queries.js';
import { DEFAULT_MIN_CELL_COUNT, protectCommercialSummary } from './disclosure.js';
import { isMainlandProvinceCode } from '../shared/mainland.js';

export type CommercialMeta = {
  provinces: Registry['provinces'];
  cities: Registry['cities'];
  districts: Registry['districts'];
  claimTypes: ClaimType[];
  today: string;
  latestDate: string;
  mode: 'commercial';
  features: CommercialFeatures;
  dataInfo: { version: string; registryVersion: string; importedAt: string; earliestDate: string; dateBasis: 'reported'; amountBasis: 'source-unconfirmed' | 'source-approved'; amountCurrency?: string; amountUnit?: string; amountDefinition?: string };
  coverage?: { includedCount: number | null; locatedCount: number | null; unknownLocationCount: number | null; unknownTypeCount: number | null; unresolvedIssueRecords: number | null; locationCoverageRate: number | null; unresolvedAcknowledged: boolean | null };
};

export class CommercialRepository {
  private readonly registryVersion: string;

  constructor(private readonly pool: Pool, private readonly registry: Registry, private readonly today: string) {
    this.registryVersion = createHash('sha256').update(JSON.stringify(registry)).digest('hex');
  }

  private async activeDataset() {
    const result = await this.pool.query<{ version: string; imported_at: Date | string; earliest_date: string; latest_date: string; amount_metric_approved: boolean; amount_metric_currency: string | null; amount_metric_unit: string | null; amount_metric_definition: string | null; included_count: string | null; located_count: string | null; unknown_location_count: string | null; unknown_type_count: string | null; issue_record_count: string | null; location_coverage_rate: string | null; unresolved_acknowledged: boolean | null }>(
      'SELECT version, imported_at, earliest_date, latest_date, amount_metric_approved, amount_metric_currency, amount_metric_unit, amount_metric_definition, included_count, located_count, unknown_location_count, unknown_type_count, issue_record_count, location_coverage_rate, unresolved_acknowledged FROM claim_active_dataset',
    );
    const dataset = result.rows[0];
    if (!dataset) throw new Error('当前没有已激活的理赔数据批次');
    return dataset;
  }

  async getMeta(audience: 'internal' | 'customer' = 'internal'): Promise<CommercialMeta> {
    const dataset = await this.activeDataset();
    const provinces = this.registry.provinces.filter(region => isMainlandProvinceCode(region.adcode));
    const provinceCodes = new Set(provinces.map(region => region.adcode));
    return {
      provinces,
      cities: this.registry.cities.filter(region => provinceCodes.has(region.provinceCode)),
      districts: this.registry.districts.filter(region => provinceCodes.has(region.provinceCode)),
      claimTypes: [...CLAIM_TYPES, ...IMPORTED_CLAIM_TYPES],
      today: this.today,
      latestDate: dataset.latest_date,
      mode: 'commercial',
      features: { claimsDetails: false, weather: false, amountMetric: dataset.amount_metric_approved },
      dataInfo: { version: dataset.version, registryVersion: this.registryVersion, importedAt: new Date(dataset.imported_at).toISOString(), earliestDate: dataset.earliest_date,
        dateBasis: 'reported', amountBasis: dataset.amount_metric_approved ? 'source-approved' : 'source-unconfirmed',
        ...(dataset.amount_metric_approved ? {
          amountCurrency: dataset.amount_metric_currency!, amountUnit: dataset.amount_metric_unit!, amountDefinition: dataset.amount_metric_definition!,
        } : {}) },
      ...(audience === 'internal' ? { coverage: {
        includedCount: dataset.included_count === null ? null : Number(dataset.included_count),
        locatedCount: dataset.located_count === null ? null : Number(dataset.located_count),
        unknownLocationCount: dataset.unknown_location_count === null ? null : Number(dataset.unknown_location_count),
        unknownTypeCount: dataset.unknown_type_count === null ? null : Number(dataset.unknown_type_count),
        unresolvedIssueRecords: dataset.issue_record_count === null ? null : Number(dataset.issue_record_count),
        locationCoverageRate: dataset.location_coverage_rate === null ? null : Number(dataset.location_coverage_rate),
        unresolvedAcknowledged: dataset.unresolved_acknowledged,
      } } : {}),
    };
  }

  async verifyApiRole(): Promise<void> {
    const result = await this.pool.query<{ raw_read: boolean; summary_exec: boolean }>(
      `SELECT
         has_table_privilege(current_user, 'public.claim_identity', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_source_record', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_case', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_import_batch', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_current_batch', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_batch_release', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_batch_activation', 'SELECT') AS raw_read,
         has_function_privilege(current_user, 'public.claim_public_summary(date,date,text,text,text,boolean,boolean,text)', 'EXECUTE') AS summary_exec`,
    );
    if (!result.rows[0] || result.rows[0].raw_read || !result.rows[0].summary_exec) {
      throw new Error('理赔 API 数据库账号未通过最小权限检查。');
    }
  }

  async summarize(query: Query): Promise<Summary> {
    const meta = await this.getMeta();
    if (query.district || query.province || query.city) throw new Error('商业版首发固定开放全国省级汇总。');
    const parentCode = '100000';
    const children = this.registry.provinces.filter(region => region.parentCode === parentCode && isMainlandProvinceCode(region.adcode));
    const directProvince = !!query.province && this.registry.provinces.find(region => region.adcode === query.province)?.direct;
    if (query.start !== meta.dataInfo.earliestDate || query.end !== meta.latestDate || query.type !== 'all') {
      throw new Error('商业版首发固定按全部数据期间和全部案件类型展示。');
    }
    const result = await this.pool.query<{ child_code: string | null; claim_count: string | null; amount_minor: string | null; suppressed: boolean; scope_suppressed: boolean }>(
      'SELECT * FROM claim_public_summary($1::date, $2::date, $3::text, $4::text, $5::text, $6::boolean, $7::boolean, $8::text)',
      [query.start, query.end, query.type, query.province ?? null, query.city ?? null, !!directProvince, meta.features.amountMetric && query.metric === 'amount', meta.dataInfo.version],
    );
    const counts = new Map(result.rows.map(row => [row.child_code, row.claim_count === null ? null : Number(row.claim_count)]));
    const hidden = new Set(result.rows.filter(row => row.suppressed).map(row => row.child_code));
    const scopeSuppressed = result.rows.some(row => row.scope_suppressed);
    const regions: RegionStat[] = children.map(region => ({ ...region, count: counts.get(region.adcode) ?? (hidden.has(region.adcode) ? null : 0), ...(hidden.has(region.adcode) ? { suppressed: true } : {}) }));
    const unallocatedCount = counts.get(null) ?? (hidden.has(null) ? null : 0);
    const totalCount = result.rows.some(row => row.claim_count === null) ? null : result.rows.reduce((sum, row) => sum + Number(row.claim_count || 0), 0);
    let totalPaidFen: number | undefined;
    let unallocatedPaidFen: number | undefined;
    if (meta.features.amountMetric) {
      const amounts = new Map(result.rows.map(row => [row.child_code, Number(row.amount_minor || 0)]));
      for (const region of regions) region.paidFen = hidden.has(region.adcode) ? undefined : amounts.get(region.adcode) || 0;
      if (result.rows.every(row => row.amount_minor !== null)) {
        totalPaidFen = [...amounts.values()].reduce((sum, amount) => sum + amount, 0);
        unallocatedPaidFen = amounts.get(null) || 0;
      }
    }
    const summary: Summary = {
      regions,
      totalCount,
      ...(totalPaidFen !== undefined ? { totalPaidFen, unallocatedPaidFen } : {}),
      updatedAt: meta.dataInfo.importedAt,
      source: '公司理赔数据批次',
      start: query.start,
      end: query.end,
      type: query.type,
      unallocatedCount,
    };
    return protectCommercialSummary(summary, { amountMetric: meta.features.amountMetric, minCellCount: DEFAULT_MIN_CELL_COUNT, metric: query.metric, scopeSuppressed });
  }

  async close(): Promise<void> { await this.pool.end(); }
  async healthCheck(): Promise<void> { await this.pool.query('SELECT 1'); }
}
