export type Region = { adcode: string; name: string; provinceCode: string; parentCode: string; cityCode?: string; level: 'province' | 'city' | 'district'; center: [number, number] };
export type MapDestination = { name: string; center: [number, number] };
export type Province = Region & { direct: boolean };
export type Registry = { provinces: Province[]; cities: Region[]; districts: Region[] };
export type Metric = 'amount' | 'count';
export const CLAIM_TYPES = ['身故', '意外医疗', '意外伤残', '行程延误', '行李损失', '紧急救援'] as const;
export const IMPORTED_CLAIM_TYPES = ['门诊意外医疗', '门诊急性病医疗', '航班延误', '住院意外医疗', '航班取消', '邮轮取消', '邮轮变更', '旅行变更', '住院急性病医疗', '邮轮延误', '个人责任', '个人随身行李损失', '行李延误', '急性病医疗', '意外身故', '个人钱财损失', '急性病身故', '类型未明确'] as const;
export type ClaimType = typeof CLAIM_TYPES[number] | typeof IMPORTED_CLAIM_TYPES[number];
export type Claim = { id: string; provinceCode?: string; cityCode?: string; districtCode?: string; regionName?: string; type: ClaimType; activityType?: string; caseNarrative?: string; occurredOn?: string; reportedOn?: string; closedOn?: string; closedWindowStart?: string; closedWindowEndExclusive?: string; paidFen: number; decision?: 'paid' | 'denied' | 'pending' };
export type ClaimsDateBasis = 'reported' | 'closed';
export type ClaimsAmountBasis = 'estimated-plus-actual' | 'claim-money' | 'source-unconfirmed' | 'source-approved';
export type DatasetInfo = { mode: 'pilot' | 'commercial'; version: string; importedAt: string; earliestDate: string; latestDate: string; dateBasis: ClaimsDateBasis; amountBasis: ClaimsAmountBasis; amountCurrency?: string; amountUnit?: string; amountDefinition?: string; inputCount: number; includedCount: number; excludedCount: number; excludedPaidFen: number; sourcePaidFen: number; registryVersion: string; issueCount: number; previewOnly?: boolean };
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
export type CommercialClaim = Omit<Claim, 'caseNarrative' | 'paidFen'> & { paidFen?: number };
export type CommercialClaimPage = Omit<ClaimPage, 'items' | 'totalPaidFen'> & { items: CommercialClaim[]; totalPaidFen?: number };
export type ForecastDay = { date: string; condition: string; icon: 'sun' | 'cloud' | 'rain' | 'storm' | 'wind' | 'snow' | 'fog'; min: number; max: number; wind: string; conditionCode?: string; windScale?: number };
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
  sourceUrl?: string; attributions?: string[]; forecastLocation?: string;
};
export type ForecastRiskKind = 'rain' | 'storm' | 'wind' | 'snow' | 'fog' | 'typhoon' | 'heat' | 'cold';
export type ForecastRisk = {
  id: string; regionCode: string; provinceCode: string; regionName: string; location: [number, number]; date: string;
  kind: ForecastRiskKind; severity: 'focus' | 'extreme'; title: string; reason: string;
  condition: string; conditionCode?: string; min: number; max: number; wind: string; forecastLocation: string;
};
export type OfficialWeatherAlert = {
  id: string; senderName: string; issuedTime: string; messageType: 'alert' | 'update' | 'cancel' | string;
  supersedes: string[]; eventName: string; eventCode: string; severity: 'unknown' | 'minor' | 'moderate' | 'severe' | 'extreme';
  colorCode: string; color: { red: number; green: number; blue: number; alpha: number };
  effectiveTime: string; onsetTime?: string; expireTime: string; headline: string; description: string;
  criteria?: string; instruction?: string; points: { regionCode: string; regionName: string; coordinates: [number, number] }[];
};
export type NationalWeather = {
  source: string; sourceUrl?: string; attributions?: string[]; issuedAt: string; fetchedAt: string;
  days: string[]; risks: ForecastRisk[]; alerts: OfficialWeatherAlert[]; monitoredRegions: number; failedRegions: string[]; stale: boolean;
  alertFailedRegions: string[];
};
export type NationalWeatherForecastPart = Pick<NationalWeather, 'source' | 'sourceUrl' | 'attributions' | 'issuedAt' | 'fetchedAt' | 'days' | 'risks' | 'monitoredRegions' | 'failedRegions' | 'stale'>;
export type NationalWeatherAlertsPart = Pick<NationalWeather, 'source' | 'sourceUrl' | 'attributions' | 'issuedAt' | 'fetchedAt' | 'alerts' | 'alertFailedRegions' | 'stale'>;
export type ConsularNoticeType = 'do_not_travel' | 'safety_reminder' | 'other';
export type ConsularTopicCategory = 'destination_risk' | 'weather' | 'natural_disaster' | 'health' | 'local_rules' | 'personal_security' | 'other_risk' | 'filtered_fraud' | 'filtered_routine_travel' | 'filtered_event_or_general';
export type ConsularDisplayDecision = 'active' | 'active_source_confirmed' | 'needs_review' | 'expired' | 'superseded' | 'invalid' | 'filtered';
export type ConsularValidityBasis = 'official_date' | 'source_confirmed_no_end' | 'recency_window' | 'manual_override' | 'unknown';
export type ConsularSourceConfig = {
  id: string; country: string; consulateName: string; homepageUrl: string; listingUrl: string; parser: 'mfa' | 'consulate';
};
export type ConsularSafetyNotice = {
  sourceId: string; title: string; publishedAt: string; content: string;
  sourceUrl: string; contentHash: string; fetchedAt: string;
  sourceKey?: string; country?: string; consulateName?: string; listingUrl?: string;
  noticeType?: ConsularNoticeType; officialEffectiveFrom?: string | null; officialEffectiveTo?: string | null;
  topicCategory?: ConsularTopicCategory;
  validityBasis?: ConsularValidityBasis; reviewAt?: string | null; displayDecision?: ConsularDisplayDecision;
  displayReason?: string; lastSeenInListingAt?: string | null; supersedesSourceId?: string | null; supersededBySourceId?: string | null; parserVersion?: string;
};
export type ConsularSafetyFeed = {
  sourceUrl: string; sourceUrls?: string[]; items: ConsularSafetyNotice[]; publishedCount?: number; reviewCount?: number; sourceCount?: number; stale?: boolean; syncing?: boolean;
  lastAttemptAt: string | null; lastSuccessAt: string | null; lastError: string | null;
};
export type Session = { mode: 'demo' | 'pilot' | 'commercial'; displayName: string; authenticated: boolean };
export type RuntimeMode = 'demo' | 'pilot' | 'commercial';
export type CommercialFeatures = { claimsDetails: boolean; weather: boolean; amountMetric: boolean };
