import { z } from 'zod';
import { CLAIM_TYPES, IMPORTED_CLAIM_TYPES, type Claim, type Snapshot, type Registry, type Summary, type ClaimPage } from '../shared/types.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}, '日期无效');
export const querySchema = z.object({
  start: date, end: date, type: z.enum(['all', ...CLAIM_TYPES, ...IMPORTED_CLAIM_TYPES]).default('all'),
  province: z.string().regex(/^\d{6}$/).optional(), city: z.string().regex(/^\d{6}$/).optional(),
  district: z.string().regex(/^\d{6}$/).optional(),
  unallocated: z.literal('1').optional(),
  metric: z.enum(['amount', 'count']).default('amount'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(8),
}).refine(q => q.start <= q.end, '开始日期不能晚于结束日期');
export type Query = z.infer<typeof querySchema>;
const districtIndexes = new WeakMap<Registry, Map<string, Registry['districts'][number]>>();
const offsetDate = (value: string, offset: number) => new Date(Date.parse(`${value}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
function location(claim: Claim, registry: Registry) {
  let index = districtIndexes.get(registry);
  if (!index) { index = new Map(registry.districts.map(d => [d.adcode, d])); districtIndexes.set(registry, index); }
  const district = claim.districtCode ? index.get(claim.districtCode) : undefined;
  return { provinceCode: claim.provinceCode || district?.provinceCode, cityCode: claim.cityCode || district?.cityCode, districtCode: claim.districtCode };
}
export function supportsClosedDateRange(snapshot: Snapshot, query: Query) {
  if (snapshot.dataset?.dateBasis !== 'closed') return true;
  const fullBatch = query.start === snapshot.dataset.earliestDate && query.end === snapshot.dataset.latestDate;
  const requestedEndExclusive = offsetDate(query.end, 1);
  return snapshot.claims.every(claim => {
    if (claim.closedOn) return true;
    if (!claim.closedWindowStart || !claim.closedWindowEndExclusive) return fullBatch;
    const overlaps = claim.closedWindowStart < requestedEndExclusive && claim.closedWindowEndExclusive > query.start;
    return !overlaps || (claim.closedWindowStart >= query.start && claim.closedWindowEndExclusive <= requestedEndExclusive);
  });
}

export function selectClaims(snapshot: Snapshot, registry: Registry, query: Query, options: { details?: boolean } = {}) {
  const detailCutoff = options.details && snapshot.dataset?.mode === 'pilot' && snapshot.dataset.dateBasis === 'closed'
    ? offsetDate(snapshot.dataset.latestDate, -364) : undefined;
  const start = detailCutoff && query.start < detailCutoff ? detailCutoff : query.start;
  const requestedEndExclusive = offsetDate(query.end, 1);
  return snapshot.claims.filter(c => {
    const place = location(c, registry);
    const day = snapshot.dataset?.dateBasis === 'reported' ? c.reportedOn
      : snapshot.dataset?.dateBasis === 'closed' ? c.closedOn : c.occurredOn;
    const undatedClosedRecordInFullBatch = snapshot.dataset?.dateBasis === 'closed' && !day
      && !c.closedWindowStart && !options.details && query.start === snapshot.dataset.earliestDate && query.end === snapshot.dataset.latestDate;
    const closedWindowInRange = snapshot.dataset?.dateBasis === 'closed' && !day && !!c.closedWindowStart && !!c.closedWindowEndExclusive
      && c.closedWindowStart >= start && c.closedWindowEndExclusive <= requestedEndExclusive;
    const childCode = query.city ? place.districtCode : query.province
      ? (registry.provinces.find(p => p.adcode === query.province)?.direct ? place.provinceCode : place.cityCode) : place.provinceCode;
    return (!query.province || place.provinceCode === query.province) && (!query.city || place.cityCode === query.city)
      && (!query.unallocated || !childCode)
      && (!query.district || place.districtCode === query.district)
      && (undatedClosedRecordInFullBatch || closedWindowInRange || (!!day && day >= start && day <= query.end))
      && (query.type === 'all' || c.type === query.type);
  });
}
export function summarize(snapshot: Snapshot, registry: Registry, query: Query): Summary {
  const claims = selectClaims(snapshot, registry, query);
  const parent = query.city || query.province || '100000';
  const direct = !query.city && registry.provinces.find(p => p.adcode === query.province)?.direct;
  const children = direct ? registry.provinces.filter(p => p.adcode === query.province)
    : [...registry.provinces, ...registry.cities, ...registry.districts].filter(c => c.parentCode === parent);
  const results = children.map(region => ({ ...region, count: 0, paidFen: 0, deniedCount: 0, exposure: 0, accidentRate: null }));
  const byCode = new Map(results.map(r => [r.adcode, r]));
  let unallocatedCount = 0, unallocatedPaidFen = 0;
  for (const claim of claims) {
    const place = location(claim, registry);
    const code = query.city ? place.districtCode : query.province ? (direct ? place.provinceCode : place.cityCode) : place.provinceCode;
    const entry = code ? byCode.get(code) : undefined;
    if (entry) { entry.count++; entry.paidFen += claim.paidFen; if (claim.decision === 'denied') entry.deniedCount++; }
    else { unallocatedCount++; unallocatedPaidFen += claim.paidFen; }
  }
  const field = query.metric === 'amount' ? 'paidFen' : 'count';
  results.sort((a, b) => b[field] - a[field] || a.adcode.localeCompare(b.adcode));
  return { regions: results, totalCount: claims.length, totalPaidFen: claims.reduce((sum, c) => sum + c.paidFen, 0),
    totalDeniedCount: claims.filter(c => c.decision === 'denied').length, totalExposure: 0, accidentRate: null,
    coveredDistricts: new Set(claims.map(c => c.districtCode).filter(Boolean)).size,
    updatedAt: snapshot.updatedAt, source: snapshot.source, start: query.start, end: query.end, type: query.type,
    unallocatedCount, unallocatedPaidFen, ...(snapshot.dataset ? { dataset: snapshot.dataset } : {}) };
}
export function paginateClaims(snapshot: Snapshot, registry: Registry, query: Query): ClaimPage {
  const filtered = selectClaims(snapshot, registry, query, { details: true }).sort((a, b) => b.paidFen - a.paidFen || a.id.localeCompare(b.id));
  const start = (query.page - 1) * query.pageSize;
  const items = filtered.slice(start, start + query.pageSize).map(claim => {
    const { closedWindowStart: _closedWindowStart, closedWindowEndExclusive: _closedWindowEndExclusive, ...publicClaim } = claim;
    return publicClaim;
  });
  return { items, total: filtered.length, page: query.page, pageSize: query.pageSize,
    totalPaidFen: filtered.reduce((sum, c) => sum + c.paidFen, 0), updatedAt: snapshot.updatedAt, ...(snapshot.dataset ? { dataset: snapshot.dataset } : {}) };
}
