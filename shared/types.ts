export type Region = { adcode: string; name: string; provinceCode: string; parentCode: string; cityCode?: string; level: 'province' | 'city' | 'district'; center: [number, number] };
export type Province = Region & { direct: boolean };
export type Registry = { provinces: Province[]; cities: Region[]; districts: Region[] };
export type Metric = 'amount' | 'count';
export const CLAIM_TYPES = ['身故', '意外医疗', '意外伤残', '行程延误', '行李损失', '紧急救援'] as const;
export const IMPORTED_CLAIM_TYPES = ['门诊意外医疗', '门诊急性病医疗', '航班延误', '住院意外医疗', '航班取消', '邮轮取消', '邮轮变更', '旅行变更', '住院急性病医疗', '邮轮延误', '个人责任', '个人随身行李损失', '行李延误', '急性病医疗', '意外身故', '个人钱财损失', '急性病身故', '类型未明确'] as const;
export type ClaimType = typeof CLAIM_TYPES[number] | typeof IMPORTED_CLAIM_TYPES[number];
export type Claim = { id: string; provinceCode?: string; cityCode?: string; districtCode?: string; type: ClaimType; occurredOn?: string; reportedOn?: string; paidFen: number; decision?: 'paid' | 'denied' | 'pending' };
export type DatasetInfo = { mode: 'pilot' | 'commercial'; version: string; importedAt: string; earliestDate: string; latestDate: string; dateBasis: 'reported'; amountBasis: 'source-unconfirmed'; inputCount: number; includedCount: number; excludedCount: number; excludedPaidFen: number; sourcePaidFen: number; registryVersion: string; issueCount: number };
export type Snapshot = { updatedAt: string; source: string; claims: Claim[]; dataset?: DatasetInfo; claimTypes?: ClaimType[] };
export type RegionStat = Region & { count: number | null; paidFen?: number; suppressed?: boolean; deniedCount?: number; exposure?: number; accidentRate?: number | null };
export type Summary = {
  regions: RegionStat[]; totalCount: number | null; totalPaidFen?: number; coveredDistricts?: number;
  totalDeniedCount?: number; totalExposure?: number; accidentRate?: number | null;
  updatedAt: string; source: string; start: string; end: string; type: string;
  unallocatedCount?: number | null; unallocatedPaidFen?: number; dataset?: DatasetInfo;
  disclosure?: { minCellCount: number; totalCountSuppressed: boolean; suppressedRegionCount: number; unallocatedSuppressed: boolean; scopeSuppressed?: boolean; amounts: 'available' | 'withheld' };
};
export type ClaimPage = { items: Claim[]; total: number; page: number; pageSize: number; totalPaidFen: number; updatedAt: string; dataset?: DatasetInfo };
export type ForecastDay = { date: string; condition: string; icon: 'sun' | 'cloud' | 'rain' | 'storm' | 'wind'; min: number; max: number; wind: string };
export type Warning = {
  id: string; cityCode: string; cityName: string; title: string; kind: 'rain' | 'storm' | 'wind' | 'snow' | 'fog' | 'typhoon';
  level: '蓝色' | '黄色' | '橙色' | '红色'; issuedAt: string; expiresAt: string; description: string;
  provinceCode: string; districtCode: string; districtName: string;
  location: [number, number]; riskDates: string[];
};
export type Weather = {
  source: string; issuedAt: string; fetchedAt: string; expiresAt: string; stale: boolean;
  warnings: Warning[]; days: ForecastDay[]; cityCode?: string;
  riskWindow: string[];
};
export type Session = { mode: 'demo' | 'pilot' | 'commercial'; displayName: string; authenticated: boolean };
export type RuntimeMode = 'demo' | 'pilot' | 'commercial';
export type CommercialFeatures = { claimsDetails: false; weather: false; amountMetric: boolean };
