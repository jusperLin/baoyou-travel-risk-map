import { CLAIM_TYPES } from '../../shared/types.js';
import type { Claim, ConsularSafetyFeed, NationalWeather, Snapshot } from '../../shared/types.js';
import { createDemoSnapshot, createDemoWeather, offsetDate, registry, today } from '../../server/data.js';
import { paginateClaims, querySchema, summarize, supportsClosedDateRange } from '../../server/queries.js';
import { createNationalWeatherForecastParts } from '../../server/national-weather.js';
import { createQWeatherAlert, createQWeatherForecast } from '../../server/qweather.js';
import consularSnapshot from '../data/consular-safety-snapshot.json';
import claimsSnapshot from '../data/claims-public-snapshot.json';

export type PagesEnv = {
  [key: string]: unknown;
  QWEATHER_API_HOST?: string;
  QWEATHER_API_KEY?: string;
  CLAIMS_PUBLIC_API_MODE?: 'demo' | 'live' | 'test-snapshot';
  CLAIMS_PUBLIC_API_URL?: string;
  CLAIMS_PUBLIC_API_TOKEN?: string;
  CONSULAR_PUBLIC_SNAPSHOT?: { get(key: string): Promise<{ json(): Promise<unknown> } | null> };
};
type PagesContext = { request: Request; env: PagesEnv };
const testSnapshotQueryKeys = new Set(['start', 'end', 'type', 'province', 'city', 'district', 'unallocated', 'metric', 'page', 'pageSize']);

let cachedWeatherServices: {
  apiHost: string;
  apiKey: string;
  forecast: NonNullable<ReturnType<typeof createQWeatherForecast>>;
  alert: NonNullable<ReturnType<typeof createQWeatherAlert>>;
  national: ReturnType<typeof createNationalWeatherForecastParts>;
} | undefined;

function getWeatherServices(env: PagesEnv) {
  const apiHost = env.QWEATHER_API_HOST;
  const apiKey = env.QWEATHER_API_KEY;
  if (!apiHost && !apiKey) return undefined;
  if (!apiHost || !apiKey) throw new Error('和风天气服务端密钥配置不完整。');
  if (cachedWeatherServices?.apiHost === apiHost && cachedWeatherServices.apiKey === apiKey) return cachedWeatherServices;

  const forecast = createQWeatherForecast({ apiHost, apiKey });
  const alert = createQWeatherAlert({ apiHost, apiKey });
  if (!forecast || !alert) throw new Error('和风天气服务端密钥配置不完整。');
  cachedWeatherServices = {
    apiHost, apiKey, forecast, alert,
    national: createNationalWeatherForecastParts(async code => forecast(code), async code => alert(code)),
  };
  return cachedWeatherServices;
}

const pagesSafetyFeed = consularSnapshot as ConsularSafetyFeed;
const pagesClaimsSnapshot = claimsSnapshot as unknown as {
  schemaVersion: number;
  generatedAt: string;
  meta: Record<string, unknown>;
  claims: Claim[];
  dataset?: Snapshot['dataset'];
};
const emptyNationalWeather = (asOfDate: string): NationalWeather => ({
  source: '虚拟天气数据 · 不用于出行决策', issuedAt: `${asOfDate}T06:00:00+08:00`, fetchedAt: `${asOfDate}T06:00:00+08:00`,
  days: [], risks: [], alerts: [], monitoredRegions: 0, failedRegions: [], alertFailedRegions: [], stale: false,
});

async function getConsularSafetyFeed(env: PagesEnv): Promise<ConsularSafetyFeed> {
  const bucket = env.CONSULAR_PUBLIC_SNAPSHOT;
  if (!bucket) return pagesSafetyFeed;
  try {
    const object = await bucket.get('consular/current.json');
    if (!object) throw new Error('snapshot missing');
    const remote = await object.json() as ConsularSafetyFeed;
    if (!Array.isArray(remote.items) || typeof remote.sourceUrl !== 'string') throw new Error('snapshot schema invalid');
    const lastSuccess = remote.lastSuccessAt ? Date.parse(remote.lastSuccessAt) : Number.NaN;
    const stale = remote.stale || !Number.isFinite(lastSuccess) || Date.now() - lastSuccess > 6 * 60 * 60 * 1000;
    return stale ? { ...remote, stale: true, lastError: remote.lastError || '公开资讯快照超过 6 小时未成功刷新。' } : remote;
  } catch {
    return { ...pagesSafetyFeed, stale: true, lastError: '公开资讯快照暂时不可用，当前显示上一版快照。' };
  }
}

function clientDate(url: URL) {
  const value = url.searchParams.get('clientDate');
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return today;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value ? value : today;
}

const json = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: { 'Cache-Control': 'no-store' },
});

function publicRegion(value: unknown, province = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  return {
    adcode: row.adcode, name: row.name, provinceCode: row.provinceCode, parentCode: row.parentCode,
    ...(typeof row.cityCode === 'string' ? { cityCode: row.cityCode } : {}), level: row.level,
    center: Array.isArray(row.center) && row.center.length === 2 ? row.center : undefined,
    ...(province && typeof row.direct === 'boolean' ? { direct: row.direct } : {}),
  };
}

function sanitizePublicClaims(path: string, body: unknown, weatherAvailable?: boolean): unknown | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const row = body as Record<string, unknown>;
  if (path === 'v1/meta') {
    const regions = (key: 'provinces' | 'cities' | 'districts', province = false) => Array.isArray(row[key])
      ? row[key].map(value => publicRegion(value, province)).filter(Boolean) : undefined;
    if (!Array.isArray(row.claimTypes) || typeof row.today !== 'string' || typeof row.latestDate !== 'string') return undefined;
    return {
      provinces: regions('provinces', true), cities: regions('cities'), districts: regions('districts'),
      claimTypes: row.claimTypes.filter((value): value is string => typeof value === 'string'),
      today: row.today, latestDate: row.latestDate, mode: 'commercial',
      ...(row.publicTestData === true ? { publicTestData: true } : {}),
      features: row.features && typeof row.features === 'object' && !Array.isArray(row.features)
        ? { claimsDetails: (row.features as Record<string, unknown>).claimsDetails === true,
          weather: weatherAvailable ?? (row.features as Record<string, unknown>).weather === true,
          amountMetric: (row.features as Record<string, unknown>).amountMetric === true } : undefined,
      dataInfo: row.dataInfo && typeof row.dataInfo === 'object' && !Array.isArray(row.dataInfo)
        ? Object.fromEntries(['version', 'registryVersion', 'importedAt', 'earliestDate', 'dateBasis', 'amountBasis', 'amountCurrency', 'amountUnit', 'amountDefinition']
          .filter(key => typeof (row.dataInfo as Record<string, unknown>)[key] === 'string')
          .map(key => [key, (row.dataInfo as Record<string, unknown>)[key]])) : undefined,
    };
  }
  if (path === 'v1/risk/claims') {
    if (!Array.isArray(row.items) || !Number.isInteger(row.total) || !Number.isInteger(row.page) || !Number.isInteger(row.pageSize)
      || typeof row.updatedAt !== 'string' || (row.totalPaidFen !== undefined && !Number.isFinite(row.totalPaidFen))) return undefined;
    const items = row.items.map(value => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      const claim = value as Record<string, unknown>;
      if (typeof claim.id !== 'string' || claim.id.length > 64 || /[\u0000-\u001f]/.test(claim.id)
        || typeof claim.type !== 'string'
        || (claim.occurredOn !== undefined && (typeof claim.occurredOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(claim.occurredOn)))
        || (claim.paidFen !== undefined && (typeof claim.paidFen !== 'number' || !Number.isSafeInteger(claim.paidFen)))) return null;
      return {
        id: claim.id, type: claim.type,
        ...(typeof claim.occurredOn === 'string' ? { occurredOn: claim.occurredOn } : {}),
        ...(typeof claim.paidFen === 'number' ? { paidFen: claim.paidFen } : {}),
        ...(typeof claim.regionName === 'string' ? { regionName: claim.regionName } : {}),
        ...(typeof claim.activityType === 'string' ? { activityType: claim.activityType } : {}),
        ...(typeof claim.provinceCode === 'string' ? { provinceCode: claim.provinceCode } : {}),
        ...(typeof claim.cityCode === 'string' ? { cityCode: claim.cityCode } : {}),
        ...(typeof claim.districtCode === 'string' ? { districtCode: claim.districtCode } : {}),
      };
    });
    if (items.some(item => item === null)) return undefined;
    return { items, total: row.total, page: row.page, pageSize: row.pageSize,
      ...(typeof row.totalPaidFen === 'number' ? { totalPaidFen: row.totalPaidFen } : {}), updatedAt: row.updatedAt };
  }
  if (path === 'v1/risk/summary') {
    if (!Array.isArray(row.regions)) return undefined;
    const regions = row.regions.map(value => {
      const region = publicRegion(value);
      if (!region || !value || typeof value !== 'object') return null;
      const stats = value as Record<string, unknown>;
      return {
        ...region,
        ...(typeof stats.count === 'number' || stats.count === null ? { count: stats.count } : {}),
        ...(typeof stats.paidFen === 'number' ? { paidFen: stats.paidFen } : {}),
        ...(stats.suppressed === true ? { suppressed: true } : {}),
      };
    });
    if (regions.some(region => region === null)) return undefined;
    return {
      regions,
      ...(typeof row.totalCount === 'number' || row.totalCount === null ? { totalCount: row.totalCount } : {}),
      ...(typeof row.totalPaidFen === 'number' ? { totalPaidFen: row.totalPaidFen } : {}),
      ...(typeof row.unallocatedCount === 'number' || row.unallocatedCount === null ? { unallocatedCount: row.unallocatedCount } : {}),
      ...(typeof row.unallocatedPaidFen === 'number' ? { unallocatedPaidFen: row.unallocatedPaidFen } : {}),
      updatedAt: row.updatedAt, source: row.source, start: row.start, end: row.end, type: row.type,
      ...(row.disclosure && typeof row.disclosure === 'object' ? {
        disclosure: {
          ...(typeof (row.disclosure as Record<string, unknown>).totalCountSuppressed === 'boolean' ? { totalCountSuppressed: (row.disclosure as Record<string, unknown>).totalCountSuppressed } : {}),
          ...(Number.isInteger((row.disclosure as Record<string, unknown>).suppressedRegionCount) ? { suppressedRegionCount: (row.disclosure as Record<string, unknown>).suppressedRegionCount } : {}),
          ...(['available', 'withheld'].includes(String((row.disclosure as Record<string, unknown>).amounts)) ? { amounts: (row.disclosure as Record<string, unknown>).amounts } : {}),
        },
      } : {}),
    };
  }
  return undefined;
}

async function publicClaimsProxy(path: string, url: URL, env: PagesEnv): Promise<Response | undefined> {
  if (env.CLAIMS_PUBLIC_API_MODE !== 'live') return undefined;
  let upstreamPath: string;
  if (path === 'v1/meta') {
    if ([...url.searchParams.keys()].some(key => key !== 'clientDate')) return json({ error: '公开理赔接口不支持该查询参数。' }, 400);
    upstreamPath = '/api/v1/public/meta';
  }
  else if (path === 'v1/risk/summary' || path === 'v1/risk/claims') {
    const allowed = new Set([...testSnapshotQueryKeys, 'clientDate']);
    if ([...url.searchParams.keys()].some(key => !allowed.has(key))) return json({ error: '理赔查询参数无效。' }, 400);
    const parsed = querySchema.safeParse(Object.fromEntries([...url.searchParams.entries()].filter(([key]) => key !== 'clientDate')));
    if (!parsed.success) return json({ error: '理赔查询参数无效。' }, 400);
    upstreamPath = path.endsWith('/claims') ? '/api/v1/public/risk/claims' : '/api/v1/public/risk/summary';
  }
  else return undefined;

  const upstreamBase = env.CLAIMS_PUBLIC_API_URL?.trim();
  const token = env.CLAIMS_PUBLIC_API_TOKEN?.trim();
  if (!upstreamBase || !token || token.length < 32) return json({ error: '理赔数据服务尚未完成安全配置。' }, 503);
  let base: URL;
  try { base = new URL(upstreamBase); } catch { return json({ error: '理赔数据服务配置无效。' }, 503); }
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    return json({ error: '理赔数据服务必须使用无凭据 HTTPS 地址。' }, 503);
  }

  const upstream = new URL(upstreamPath, base);
  if (path.endsWith('/summary') || path.endsWith('/claims')) {
    const parsed = querySchema.parse(Object.fromEntries([...url.searchParams.entries()].filter(([key]) => key !== 'clientDate')));
    for (const [key, value] of Object.entries(parsed)) upstream.searchParams.set(key, String(value));
  }
  try {
    const response = await fetch(upstream, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
    const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    if (!response.ok || (contentType !== 'application/json' && !contentType?.endsWith('+json'))) {
      return json({ error: '理赔数据服务暂不可用。' }, 502);
    }
    const body = await response.arrayBuffer();
    if (body.byteLength > 1_048_576) return json({ error: '理赔数据响应超出安全限制。' }, 502);
    let decoded: unknown;
    try { decoded = JSON.parse(new TextDecoder().decode(body)); } catch { return json({ error: '理赔数据服务返回无效响应。' }, 502); }
    const sanitized = sanitizePublicClaims(path, decoded,
      !!env.QWEATHER_API_HOST?.trim() && !!env.QWEATHER_API_KEY?.trim());
    if (!sanitized) return json({ error: '理赔数据服务返回无效响应。' }, 502);
    return json(sanitized);
  } catch {
    return json({ error: '理赔数据服务暂不可用。' }, 502);
  }
}

function publicTestSnapshot(path: string, url: URL, env: PagesEnv): Response | undefined {
  if (env.CLAIMS_PUBLIC_API_MODE !== 'test-snapshot') return undefined;
  if (pagesClaimsSnapshot.schemaVersion !== 2 || pagesClaimsSnapshot.meta.publicTestData !== true
    || !Array.isArray(pagesClaimsSnapshot.claims) || pagesClaimsSnapshot.claims.length === 0) {
    return json({ error: '公开测试数据快照不可用。' }, 503);
  }
  const dataInfo = pagesClaimsSnapshot.meta.dataInfo as Record<string, unknown> | undefined;
  if (!dataInfo || typeof dataInfo.earliestDate !== 'string' || typeof pagesClaimsSnapshot.meta.latestDate !== 'string') {
    return json({ error: '公开测试数据快照缺少日期范围。' }, 503);
  }
  const snapshot: Snapshot = {
    updatedAt: String(dataInfo.importedAt || pagesClaimsSnapshot.generatedAt || ''),
    source: '经授权的测试批次',
    claims: pagesClaimsSnapshot.claims,
    dataset: pagesClaimsSnapshot.dataset,
  };
  const query = () => {
    if ([...url.searchParams.keys()].some(key => key !== 'clientDate' && !testSnapshotQueryKeys.has(key))) return undefined;
    const parsed = querySchema.safeParse({
      ...Object.fromEntries([...url.searchParams.entries()].filter(([key]) => key !== 'clientDate')),
      start: url.searchParams.get('start') || dataInfo.earliestDate,
      end: url.searchParams.get('end') || String(pagesClaimsSnapshot.meta.latestDate),
    });
    if (!parsed.success) return undefined;
    const value = parsed.data;
    const province = value.province && registry.provinces.find(region => region.adcode === value.province);
    const city = value.city && registry.cities.find(region => region.adcode === value.city);
    const district = value.district && registry.districts.find(region => region.adcode === value.district);
    if ((value.province && !province) || (value.city && (!city || (province && city.provinceCode !== province.adcode)))
      || (value.district && (!district || (city && district.cityCode !== city.adcode) || (province && district.provinceCode !== province.adcode)))) return undefined;
    return value;
  };
  if (path === 'v1/meta') {
    if ([...url.searchParams.keys()].some(key => key !== 'clientDate')) return json({ error: '公开理赔接口不支持该查询参数。' }, 400);
    const meta = { ...pagesClaimsSnapshot.meta, today: clientDate(url) };
    const sanitized = sanitizePublicClaims(path, meta);
    return sanitized ? json(sanitized) : json({ error: '公开测试数据快照无效。' }, 503);
  }
  if (path === 'v1/risk/summary') {
    const filters = query();
    if (!filters) return json({ error: '筛选参数无效，请检查日期、地区和案件类型。' }, 400);
    if (!supportsClosedDateRange(snapshot, filters)) return json({ error: '该统计日期边界与已验证的结案查询区间不一致，请使用全部历史或系统提供的统计周期。' }, 400);
    const sanitized = sanitizePublicClaims(path, summarize(snapshot, registry, filters));
    return sanitized ? json(sanitized) : json({ error: '所选公开汇总不可用。' }, 404);
  }
  if (path === 'v1/risk/claims') {
    const filters = query();
    if (!filters) return json({ error: '筛选参数无效，请检查日期、地区和案件类型。' }, 400);
    if (!supportsClosedDateRange(snapshot, filters)) return json({ error: '该统计日期边界与已验证的结案查询区间不一致，请使用全部历史或系统提供的统计周期。' }, 400);
    const sanitized = sanitizePublicClaims(path, paginateClaims(snapshot, registry, filters));
    return sanitized ? json(sanitized) : json({ error: '所选案件明细不可用。' }, 404);
  }
  return undefined;
}

export async function onRequestGet({ request, env }: PagesContext) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '');
  const asOfDate = clientDate(url);

  const snapshotResponse = publicTestSnapshot(path, url, env);
  if (snapshotResponse) return snapshotResponse;
  const claimsResponse = await publicClaimsProxy(path, url, env);
  if (claimsResponse) return claimsResponse;

  const commercialMode = env.CLAIMS_PUBLIC_API_MODE === 'live' || env.CLAIMS_PUBLIC_API_MODE === 'test-snapshot';
  if (path === 'health') return json({ status: 'ok', mode: commercialMode ? 'commercial' : 'demo' });
  if (path === 'v1/session') return json({ mode: commercialMode ? 'commercial' : 'demo', displayName: '', authenticated: false });
  if (path === 'v1/meta') return json({
    ...registry, claimTypes: CLAIM_TYPES, today: asOfDate, latestDate: offsetDate(asOfDate, -1), mode: 'demo',
    features: { claimsDetails: true, weather: true, amountMetric: true },
  });
  if (path === 'v1/notices/consular-safety') return json(await getConsularSafetyFeed(env));
  if (path === 'v1/weather/national/forecast') {
    try {
      const services = getWeatherServices(env);
      if (!services) {
        if (env.CLAIMS_PUBLIC_API_MODE === 'live') return json({ error: '生产天气服务尚未配置。' }, 503);
        const empty = emptyNationalWeather(asOfDate);
        return json({ source: empty.source, issuedAt: empty.issuedAt, fetchedAt: empty.fetchedAt, days: empty.days,
          risks: empty.risks, monitoredRegions: empty.monitoredRegions, failedRegions: empty.failedRegions, stale: empty.stale });
      }
      const forecast = await services.national.forecast();
      if (!forecast.monitoredRegions) return json({ error: '全国天气预报暂不可用。' }, 502);
      return json(forecast);
    } catch { return json({ error: '全国天气预报暂不可用。' }, 502); }
  }
  if (path === 'v1/weather/national/alerts') {
    try {
      const services = getWeatherServices(env);
      if (!services) {
        if (env.CLAIMS_PUBLIC_API_MODE === 'live') return json({ error: '生产天气服务尚未配置。' }, 503);
        const empty = emptyNationalWeather(asOfDate);
        return json({ source: empty.source, issuedAt: empty.issuedAt, fetchedAt: empty.fetchedAt,
          alerts: empty.alerts, alertFailedRegions: empty.alertFailedRegions, stale: empty.stale });
      }
      const alerts = await services.national.alerts();
      if (alerts.alertFailedRegions.length >= 31) return json({ error: '全国官方预警暂不可用。' }, 502);
      const excludeSeverity = url.searchParams.get('excludeSeverity');
      if (excludeSeverity !== null && excludeSeverity !== 'minor') return json({ error: '预警等级参数无效。' }, 400);
      return json(excludeSeverity === 'minor' ? { ...alerts, alerts: alerts.alerts.filter(item => item.severity !== 'minor') } : alerts);
    } catch { return json({ error: '全国天气服务暂不可用。' }, 502); }
  }
  if (path === 'v1/weather/national') return json({ error: '请分别请求全国预报和官方预警接口。' }, 400);
  if (path === 'v1/geocode') {
    const query = url.searchParams.get('q')?.trim() || '';
    if (query.length < 2 || query.length > 80) return json({ error: '目的地关键词长度无效。' }, 400);
    const token = typeof env.MAPBOX_ACCESS_TOKEN === 'string' ? env.MAPBOX_ACCESS_TOKEN : '';
    if (!token) return json({ error: '全球目的地搜索暂未配置。' }, 503);
    const geocodeUrl = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`);
    geocodeUrl.searchParams.set('access_token', token);
    geocodeUrl.searchParams.set('autocomplete', 'true');
    geocodeUrl.searchParams.set('language', 'zh-Hans');
    geocodeUrl.searchParams.set('limit', '6');
    geocodeUrl.searchParams.set('types', 'country,region,place,locality');
    try {
      const response = await fetch(geocodeUrl, { headers: { Accept: 'application/json' } });
      if (!response.ok) return json({ error: '全球目的地搜索暂不可用。' }, 502);
      const payload = await response.json() as { features?: { id?: string; text?: string; place_name?: string; place_type?: string[]; center?: [number, number] }[] };
      const features = (payload.features || []).filter(feature => feature.id && feature.text && feature.place_name && feature.center?.length === 2).map(feature => ({
        id: feature.id, text: feature.text, placeName: feature.place_name, type: feature.place_type?.[0] || 'place', center: feature.center,
      }));
      return json({ features });
    } catch { return json({ error: '全球目的地搜索暂不可用。' }, 502); }
  }
  if (path === 'v1/weather') {
    const city = url.searchParams.get('city') || undefined;
    const source = url.searchParams.get('source');
    if (env.CLAIMS_PUBLIC_API_MODE === 'live' && source === 'demo') return json({ error: '生产模式不提供演示天气数据。' }, 404);
    if (source !== null && source !== 'demo') return json({ error: '天气来源参数无效。' }, 400);
    if (city && ![...registry.cities, ...registry.provinces, ...registry.districts].some(region => region.adcode === city)) {
      return json({ error: '地区不存在。' }, 404);
    }
    if (city && source !== 'demo') {
      try {
        const services = getWeatherServices(env);
        if (services) return json(await services.forecast(city));
        if (env.CLAIMS_PUBLIC_API_MODE === 'live') return json({ error: '生产天气服务尚未配置。' }, 503);
      } catch { return json({ error: '天气预报服务暂不可用。' }, 502); }
    }
    if (env.CLAIMS_PUBLIC_API_MODE === 'live') return json({ error: '生产天气服务尚未配置。' }, 503);
    return json(createDemoWeather(city, asOfDate));
  }
  if (path === 'v1/risk/summary' || path === 'v1/risk/claims') {
    const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) return json({ error: '筛选参数无效，请检查日期范围和页码。' }, 400);
    const query = parsed.data;
    if ((query.province && !registry.provinces.some(region => region.adcode === query.province))
      || (query.city && !registry.cities.some(region => region.adcode === query.city && (!query.province || region.provinceCode === query.province)))) {
      return json({ error: '地区不存在。' }, 404);
    }
    if (path.endsWith('/claims')) {
      if ((!query.district && !query.city && !query.province)
        || (query.district && !registry.districts.some(region => region.adcode === query.district
          && (!query.city || region.cityCode === query.city) && (!query.province || region.provinceCode === query.province)))) {
        return json({ error: '请选择有效地区。' }, 400);
      }
      return json(paginateClaims(createDemoSnapshot(offsetDate(query.end, 1)), registry, query));
    }
    return json(summarize(createDemoSnapshot(offsetDate(query.end, 1)), registry, query));
  }
  return json({ error: '接口不存在。' }, 404);
}
