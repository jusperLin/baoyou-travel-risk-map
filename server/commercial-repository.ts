import { createHash } from 'node:crypto';
import { CLAIM_TYPES, IMPORTED_CLAIM_TYPES, type ClaimType, type CommercialClaimPage, type CommercialFeatures, type RegionStat, type Registry, type Summary } from '../shared/types.js';
import type { SqlServerClaimsDatabase } from './sqlserver-claims-db.js';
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
  dataInfo: { version: string; registryVersion: string; importedAt: string; earliestDate: string; dateBasis: 'reported' | 'closed'; amountBasis: 'source-unconfirmed' | 'source-approved'; amountCurrency?: string; amountUnit?: string; amountDefinition?: string };
  coverage?: { includedCount: number | null; locatedCount: number | null; unknownLocationCount: number | null; unknownTypeCount: number | null; unresolvedIssueRecords: number | null; locationCoverageRate: number | null; unresolvedAcknowledged: boolean | null };
};

type CommercialDatabase = Pick<SqlServerClaimsDatabase, 'query' | 'close'> & { dialect?: 'sqlserver' };

export class CommercialRepository {
  private readonly registryVersion: string;

  constructor(private readonly pool: CommercialDatabase, private readonly registry: Registry, private readonly today: string, private readonly weatherEnabled = false) {
    this.registryVersion = createHash('sha256').update(JSON.stringify(registry)).digest('hex');
  }

  private async activeDataset() {
    const result = await this.pool.query<{ version: string; imported_at: Date | string; earliest_date: string; latest_date: string; date_basis: 'reported' | 'closed' | null; amount_metric_approved: boolean; amount_metric_currency: string | null; amount_metric_unit: string | null; amount_metric_definition: string | null; included_count: string | null; located_count: string | null; unknown_location_count: string | null; unknown_type_count: string | null; issue_record_count: string | null; location_coverage_rate: string | null; unresolved_acknowledged: boolean | null }>(
      `SELECT version, imported_at, earliest_date, latest_date, date_basis, amount_metric_approved, amount_metric_currency, amount_metric_unit, amount_metric_definition, included_count, located_count, unknown_location_count, unknown_type_count, issue_record_count, location_coverage_rate, unresolved_acknowledged FROM ${this.pool.dialect === 'sqlserver' ? 'dbo.' : ''}claim_active_dataset`,
    );
    const dataset = result.rows[0];
    if (!dataset) throw new Error('当前没有已激活的理赔数据批次');
    const dateOnly = (value: string | Date) => value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
    return { ...dataset, earliest_date: dateOnly(dataset.earliest_date), latest_date: dateOnly(dataset.latest_date) };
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
      features: { claimsDetails: true, weather: this.weatherEnabled, amountMetric: dataset.amount_metric_approved },
      dataInfo: { version: dataset.version, registryVersion: this.registryVersion, importedAt: new Date(dataset.imported_at).toISOString(), earliestDate: dataset.earliest_date,
        dateBasis: dataset.date_basis || 'reported', amountBasis: dataset.amount_metric_approved ? 'source-approved' : 'source-unconfirmed',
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
    const result = this.pool.dialect === 'sqlserver'
      ? await this.pool.query<{ raw_read: boolean; summary_exec: boolean; cases_exec: boolean }>(
        `SELECT CONVERT(bit,CASE WHEN IS_SRVROLEMEMBER('sysadmin')=1 OR IS_ROLEMEMBER('db_owner')=1
           OR HAS_PERMS_BY_NAME('dbo.claim_case','OBJECT','SELECT')=1
           OR HAS_PERMS_BY_NAME('dbo.claim_source_record','OBJECT','SELECT')=1
           OR HAS_PERMS_BY_NAME('dbo.claim_identity','OBJECT','SELECT')=1 THEN 1 ELSE 0 END) AS raw_read,
         CONVERT(bit,CASE WHEN HAS_PERMS_BY_NAME('dbo.claim_public_summary','OBJECT','EXECUTE')=1 THEN 1 ELSE 0 END) AS summary_exec,
         CONVERT(bit,CASE WHEN HAS_PERMS_BY_NAME('dbo.claim_public_cases','OBJECT','EXECUTE')=1 THEN 1 ELSE 0 END) AS cases_exec`,
      )
      : await this.pool.query<{ raw_read: boolean; summary_exec: boolean; cases_exec: boolean }>(
      `SELECT
         has_table_privilege(current_user, 'public.claim_identity', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_source_record', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_case', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_import_batch', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_current_batch', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_batch_release', 'SELECT')
           OR has_table_privilege(current_user, 'public.claim_batch_activation', 'SELECT') AS raw_read,
         has_function_privilege(current_user, 'public.claim_public_summary(date,date,text,text,text,boolean,boolean,text,text,boolean)', 'EXECUTE') AS summary_exec,
         has_function_privilege(current_user, 'public.claim_public_cases(date,date,text,text,text,text,boolean,boolean,integer,integer,boolean,text)', 'EXECUTE') AS cases_exec`,
      );
    if (!result.rows[0] || result.rows[0].raw_read || !result.rows[0].summary_exec || !result.rows[0].cases_exec) {
      throw new Error('理赔 API 数据库账号未通过最小权限检查。');
    }
  }

  async summarize(query: Query): Promise<Summary> {
    const meta = await this.getMeta();
    const directProvince = !!query.province && this.registry.provinces.find(region => region.adcode === query.province)?.direct;
    const parentCode = query.district ?? query.city ?? query.province ?? '100000';
    const children = query.unallocated ? [] : query.district
      ? this.registry.districts.filter(region => region.adcode === query.district)
      : directProvince
        ? this.registry.provinces.filter(region => region.adcode === query.province)
        : [...this.registry.provinces, ...this.registry.cities, ...this.registry.districts]
          .filter(region => region.parentCode === parentCode && isMainlandProvinceCode(region.provinceCode));
    const result = await this.pool.query<{ child_code: string | null; claim_count: string | null; amount_minor: string | null; suppressed: boolean; scope_suppressed: boolean }>(
      this.pool.dialect === 'sqlserver'
        ? 'EXEC dbo.claim_public_summary @start=$1,@end=$2,@type=$3,@province=$4,@city=$5,@direct_province=$6,@include_amount=$7,@version=$8,@district=$9,@unallocated=$10'
        : 'SELECT * FROM claim_public_summary($1::date,$2::date,$3::text,$4::text,$5::text,$6::boolean,$7::boolean,$8::text,$9::text,$10::boolean)',
      [query.start, query.end, query.type, query.province ?? null, query.city ?? null, !!directProvince, meta.features.amountMetric && query.metric === 'amount', meta.dataInfo.version, query.district ?? null, !!query.unallocated],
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

  async listClaims(query: Query): Promise<CommercialClaimPage> {
    const meta = await this.getMeta();
    const directProvince = !!query.province && this.registry.provinces.find(region => region.adcode === query.province)?.direct;
    const result = await this.pool.query<{ total_count: string | number; total_paid_fen: string | number | null; items_json: string | unknown }>(
      this.pool.dialect === 'sqlserver'
        ? 'EXEC dbo.claim_public_cases @start=$1,@end=$2,@type=$3,@province=$4,@city=$5,@district=$6,@direct_province=$7,@unallocated=$8,@page=$9,@page_size=$10,@include_amount=$11,@version=$12'
        : 'SELECT * FROM claim_public_cases($1::date,$2::date,$3::text,$4::text,$5::text,$6::text,$7::boolean,$8::boolean,$9::integer,$10::integer,$11::boolean,$12::text)',
      [query.start, query.end, query.type, query.province ?? null, query.city ?? null, query.district ?? null, !!directProvince, !!query.unallocated,
        query.page, query.pageSize, meta.features.amountMetric, meta.dataInfo.version],
    );
    const row = result.rows[0];
    const rawItems = typeof row?.items_json === 'string' ? JSON.parse(row.items_json) as Record<string, unknown>[] : row?.items_json as Record<string, unknown>[] | undefined;
    const regionNames = new Map([...this.registry.provinces, ...this.registry.cities, ...this.registry.districts].map(region => [region.adcode, region.name]));
    return {
      items: (rawItems || []).map(item => ({
        id: String(item.id), type: String(item.type) as ClaimType, activityType: String(item.activityType || ''),
        ...(item.occurredOn ? { occurredOn: String(item.occurredOn) } : {}),
        ...(item.reportedOn ? { reportedOn: String(item.reportedOn) } : {}),
        ...(item.closedOn ? { closedOn: String(item.closedOn) } : {}),
        ...(item.provinceCode ? { provinceCode: String(item.provinceCode) } : {}),
        ...(item.cityCode ? { cityCode: String(item.cityCode) } : {}),
        ...(item.districtCode ? { districtCode: String(item.districtCode) } : {}),
        ...(item.regionCode && regionNames.has(String(item.regionCode)) ? { regionName: regionNames.get(String(item.regionCode))! } : {}),
        ...(item.paidFen === null || item.paidFen === undefined ? {} : { paidFen: Number(item.paidFen) }),
      })),
      total: Number(row?.total_count || 0), page: query.page, pageSize: query.pageSize,
      ...(row?.total_paid_fen == null ? {} : { totalPaidFen: Number(row.total_paid_fen) }),
      updatedAt: meta.dataInfo.importedAt,
    };
  }

  async close(): Promise<void> { await this.pool.close(); }
  async healthCheck(): Promise<void> { await this.pool.query('SELECT 1'); }
}
