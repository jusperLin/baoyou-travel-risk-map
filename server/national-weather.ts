import type { ForecastDay, ForecastRisk, NationalWeather } from '../shared/types.js';
import type { OfficialWeatherAlert } from '../shared/types.js';
import type { QWeatherAlert } from './qweather.js';
import { registry } from './data.js';

const representativeCodes = [
  '110000', '120000', '130100', '140100', '150100', '210100', '220100', '230100',
  '310000', '320100', '330100', '340100', '350100', '360100', '370100', '410100',
  '420100', '430100', '440100', '450100', '460100', '500000', '510100', '520100',
  '530100', '540100', '610100', '620100', '630100', '640100', '650100',
];
const concurrency = 4;
const failedRefreshRetryMs = 30_000;
function recordRefreshFailure(feed: 'forecast' | 'alerts', timestamp: Date, failedPoints: number, reusedPoints: number) {
  if (!failedPoints) return;
  console.warn(JSON.stringify({
    event: 'weather_refresh_failure', feed, failedPoints, reusedPoints, observedAt: timestamp.toISOString(),
  }));
}
const alertRefreshHours = [6, 8, 10, 14, 16, 20, 24];
export function nextAlertRefreshAt(timestamp: Date) {
  const chinaTime = new Date(timestamp.getTime() + 8 * 60 * 60 * 1000);
  const midnightUtc = Date.UTC(chinaTime.getUTCFullYear(), chinaTime.getUTCMonth(), chinaTime.getUTCDate()) - 8 * 60 * 60 * 1000;
  const candidates = alertRefreshHours.map(hour => midnightUtc + hour * 60 * 60 * 1000);
  return new Date(candidates.find(candidate => candidate > timestamp.getTime()) ?? midnightUtc + 24 * 60 * 60 * 1000 + 6 * 60 * 60 * 1000);
}

const forecastCacheUntilNextChinaDay = (timestamp: Date) => {
  const chinaTime = new Date(timestamp.getTime() + 8 * 60 * 60 * 1000);
  return Date.UTC(chinaTime.getUTCFullYear(), chinaTime.getUTCMonth(), chinaTime.getUTCDate() + 1) - 8 * 60 * 60 * 1000;
};
const officialSeverityRank: Record<OfficialWeatherAlert['severity'], number> = {
  unknown: 0, minor: 1, moderate: 2, severe: 3, extreme: 4,
};
const severeCondition = (day: ForecastDay) => {
  const text = day.condition;
  if (/(暴雨|大暴雨|特大暴雨|强降雨)/.test(text)) return { kind: 'rain' as const, title: '强降雨', reason: text };
  if (/(强雷|雷暴大风|冰雹|强对流)/.test(text)) return { kind: 'storm' as const, title: '强对流', reason: text };
  if (/(暴雪|大暴雪)/.test(text)) return { kind: 'snow' as const, title: '暴雪', reason: text };
  if (/(台风|飓风)/.test(text)) return { kind: 'typhoon' as const, title: '台风', reason: text };
  return undefined;
};

function percentileCut(values: number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * fraction)];
}

function buildRisks(forecasts: { code: string; days: ForecastDay[] }[], now: string): ForecastRisk[] {
  const byDate = new Map<string, { code: string; day: ForecastDay }[]>();
  for (const forecast of forecasts) for (const day of forecast.days) {
    const rows = byDate.get(day.date) || [];
    rows.push({ code: forecast.code, day });
    byDate.set(day.date, rows);
  }
  const risks: ForecastRisk[] = [];
  for (const [date, rows] of byDate) {
    const highCut = percentileCut(rows.map(row => row.day.max), .9);
    const lowCut = percentileCut(rows.map(row => row.day.min), .1);
    const windRows = rows.filter(row => row.day.windScale !== undefined);
    const windCut = windRows.length ? percentileCut(windRows.map(row => row.day.windScale!), .9) : Infinity;
    for (const { code, day } of rows) {
      const region = [...registry.cities, ...registry.provinces].find(item => item.adcode === code)!;
      const location = region.center;
      const forecastLocation = `${region.name}代表坐标附近（${location[0].toFixed(2)}, ${location[1].toFixed(2)}）`;
      const add = (kind: ForecastRisk['kind'], severity: ForecastRisk['severity'], title: string, reason: string) => risks.push({
        id: `${code}-${date}-${kind}`, regionCode: code, provinceCode: region.provinceCode, regionName: region.name,
        location, date, kind, severity, title, reason, condition: day.condition, min: day.min, max: day.max,
        conditionCode: day.conditionCode, wind: day.wind, forecastLocation,
      });
      const severe = severeCondition(day);
      if (severe) add(severe.kind, 'extreme', severe.title, `预报天气：${severe.reason}`);
      if (day.max >= 37) add('heat', 'extreme', '高温', `最高气温 ${day.max}℃，达到 37℃ 极端阈值`);
      else if (day.max >= 32 && day.max >= highCut) add('heat', 'focus', '高温重点关注', `最高气温 ${day.max}℃，达全国监测点前 10% 且不低于 32℃`);
      if (day.min <= -10) add('cold', 'extreme', '低温', `最低气温 ${day.min}℃，达到 -10℃ 极端阈值`);
      else if (day.min <= 0 && day.min <= lowCut) add('cold', 'focus', '低温重点关注', `最低气温 ${day.min}℃，达全国监测点前 10% 且不高于 0℃`);
      if (day.windScale !== undefined) {
        if (day.windScale >= 8) add('wind', 'extreme', '大风', `预报风力 ${day.windScale} 级，达到 8 级极端阈值`);
        else if (day.windScale >= 6 && day.windScale >= windCut) add('wind', 'focus', '大风重点关注', `预报风力 ${day.windScale} 级，达全国监测点前 10% 且不低于 6 级`);
      }
    }
  }
  const dateNow = now.slice(0, 10);
  return risks.filter(risk => risk.date >= dateNow).sort((a, b) =>
    (a.severity === b.severity ? 0 : a.severity === 'extreme' ? -1 : 1) || a.date.localeCompare(b.date) || a.regionName.localeCompare(b.regionName));
}

export function createNationalWeatherForecastParts(
  fetchForecast: (code: string) => Promise<{ days: ForecastDay[]; attributions?: string[] }>,
  fetchAlerts: (code: string) => Promise<{ alerts: QWeatherAlert[]; attributions?: string[] }>,
  now = () => new Date(),
) {
  type ForecastResult = { code: string; days: ForecastDay[]; attributions: string[] };
  type AlertResult = { code: string; alerts: QWeatherAlert[]; attributions: string[] };
  type ForecastCache = { until: number; fetchedAt: string; results: ForecastResult[]; failedRegions: string[]; failedCodes: string[]; stale: boolean };
  type AlertCache = { until: number; fetchedAt: string; results: AlertResult[]; failedRegions: string[]; failedCodes: string[]; stale: boolean };
  let forecastsCache: ForecastCache | undefined;
  let alertsCache: AlertCache | undefined;
  let pendingForecasts: Promise<NonNullable<typeof forecastsCache>> | undefined;
  let pendingAlerts: Promise<NonNullable<typeof alertsCache>> | undefined;
  const loadForecasts = async (timestamp: Date) => {
      if (forecastsCache && forecastsCache.until > timestamp.getTime()) return forecastsCache;
      if (pendingForecasts) return pendingForecasts;
      pendingForecasts = (async () => {
        const previous = forecastsCache;
        const results: ForecastResult[] = [];
        const failedRegions: string[] = [];
        const failedCodes: string[] = [];
        let nextIndex = 0;
        const worker = async () => {
          while (nextIndex < representativeCodes.length) {
            const code = representativeCodes[nextIndex++];
            const region = [...registry.cities, ...registry.provinces].find(item => item.adcode === code)!;
            try {
              const forecast = await fetchForecast(code);
              results.push({ code, days: forecast.days, attributions: forecast.attributions || [] });
            } catch { failedRegions.push(region.name); failedCodes.push(code); }
          }
        };
        await Promise.all(Array.from({ length: concurrency }, worker));
        const fetchedAt = timestamp.toISOString();
        if (results.length) {
          const reused = previous?.results.filter(result => failedCodes.includes(result.code)) || [];
          recordRefreshFailure('forecast', timestamp, failedRegions.length, reused.length);
          const result: ForecastCache = {
            until: forecastCacheUntilNextChinaDay(timestamp),
            fetchedAt: reused.length && previous ? previous.fetchedAt : fetchedAt,
            results: [...results, ...reused], failedRegions, failedCodes, stale: reused.length > 0,
          };
          forecastsCache = result;
          return result;
        }
        recordRefreshFailure('forecast', timestamp, failedRegions.length, previous?.results.length || 0);
        const result: ForecastCache = previous
          ? { ...previous, until: timestamp.getTime() + failedRefreshRetryMs, failedRegions, failedCodes, stale: true }
          : { until: timestamp.getTime() + failedRefreshRetryMs, fetchedAt, results, failedRegions, failedCodes, stale: false };
        forecastsCache = result;
        return result;
      })();
      try { return await pendingForecasts; }
      finally { pendingForecasts = undefined; }
  };
  const loadAlerts = async (timestamp: Date) => {
      if (alertsCache && alertsCache.until > timestamp.getTime()) return alertsCache;
      if (pendingAlerts) return pendingAlerts;
      pendingAlerts = (async () => {
        const previous = alertsCache;
        const results: AlertResult[] = [];
        const failedRegions: string[] = [];
        const failedCodes: string[] = [];
        let nextIndex = 0;
        const worker = async () => {
          while (nextIndex < representativeCodes.length) {
            const code = representativeCodes[nextIndex++];
            const region = [...registry.cities, ...registry.provinces].find(item => item.adcode === code)!;
            try {
              const alert = await fetchAlerts(code);
              results.push({ code, alerts: alert.alerts, attributions: alert.attributions || [] });
            } catch { failedRegions.push(region.name); failedCodes.push(code); }
          }
        };
        await Promise.all(Array.from({ length: concurrency }, worker));
        const fetchedAt = timestamp.toISOString();
        if (results.length) {
          const reused = previous?.results.filter(result => failedCodes.includes(result.code)) || [];
          recordRefreshFailure('alerts', timestamp, failedRegions.length, reused.length);
          const result: AlertCache = {
            until: nextAlertRefreshAt(timestamp).getTime(),
            fetchedAt: reused.length && previous ? previous.fetchedAt : fetchedAt,
            results: [...results, ...reused], failedRegions, failedCodes, stale: reused.length > 0,
          };
          alertsCache = result;
          return result;
        }
        recordRefreshFailure('alerts', timestamp, failedRegions.length, previous?.results.length || 0);
        const result: AlertCache = previous
          ? { ...previous, until: timestamp.getTime() + failedRefreshRetryMs, failedRegions, failedCodes, stale: true }
          : { until: timestamp.getTime() + failedRefreshRetryMs, fetchedAt, results, failedRegions, failedCodes, stale: false };
        alertsCache = result;
        return result;
      })();
      try { return await pendingAlerts; }
      finally { pendingAlerts = undefined; }
  };
  return {
    forecast: async () => {
      const timestamp = now();
      const forecastBatch = await loadForecasts(timestamp);
      const results = forecastBatch.results;
      const days = [...new Set(results.flatMap(result => result.days.map(day => day.date)))].sort();
      return {
        source: '天气服务由和风天气驱动', sourceUrl: 'https://www.qweather.com',
        attributions: [...new Set(results.flatMap(item => item.attributions))],
        issuedAt: forecastBatch.fetchedAt, fetchedAt: forecastBatch.fetchedAt, days,
        risks: buildRisks(results, timestamp.toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })),
        monitoredRegions: results.length, failedRegions: forecastBatch.failedRegions, stale: forecastBatch.stale,
      };
    },
    alerts: async () => {
      const timestamp = now();
      const alertBatch = await loadAlerts(timestamp);
      const results = alertBatch.results;
      return {
        source: '天气服务由和风天气驱动', sourceUrl: 'https://www.qweather.com',
        attributions: [...new Set(results.flatMap(item => item.attributions))],
        issuedAt: alertBatch.fetchedAt, fetchedAt: alertBatch.fetchedAt,
        alerts: buildOfficialAlerts(results, timestamp), alertFailedRegions: alertBatch.failedRegions, stale: alertBatch.stale,
      };
    },
  };
}

export function createNationalWeatherForecast(
  fetchForecast: (code: string) => Promise<{ days: ForecastDay[]; attributions?: string[] }>,
  fetchAlerts: (code: string) => Promise<{ alerts: QWeatherAlert[]; attributions?: string[] }>,
  now = () => new Date(),
) {
  const parts = createNationalWeatherForecastParts(fetchForecast, fetchAlerts, now);
  return async () => {
    const [forecast, alerts] = await Promise.all([parts.forecast(), parts.alerts()]);
    if (!forecast.monitoredRegions && alerts.alertFailedRegions.length >= representativeCodes.length) throw new Error('全国天气服务暂不可用。');
    const result: NationalWeather = {
      ...forecast, alerts: alerts.alerts, alertFailedRegions: alerts.alertFailedRegions,
      attributions: [...new Set([...(forecast.attributions || []), ...(alerts.attributions || [])])],
    };
    return result;
  };
}

function buildOfficialAlerts(
  results: { code: string; alerts: QWeatherAlert[]; attributions: string[] }[],
  now: Date,
): OfficialWeatherAlert[] {
  const superseded = new Set<string>();
  const current: { alert: (typeof results)[number]['alerts'][number]; regionCode: string }[] = [];
  for (const result of results) for (const alert of result.alerts) {
    for (const id of alert.messageType?.supersedes || []) superseded.add(id);
    current.push({ alert, regionCode: result.code });
  }
  const byId = new Map<string, OfficialWeatherAlert>();
  for (const { alert, regionCode } of current) {
    if (!alert.id || alert.messageType?.code === 'cancel' || superseded.has(alert.id)) continue;
    const effective = Date.parse(alert.effectiveTime);
    const expires = Date.parse(alert.expireTime);
    if (!Number.isFinite(effective) || !Number.isFinite(expires) || effective > now.getTime() || expires <= now.getTime()) continue;
    const region = [...registry.provinces, ...registry.cities].find(item => item.adcode === regionCode)!;
    const item = byId.get(alert.id) || {
      id: alert.id, senderName: alert.senderName || '', issuedTime: alert.issuedTime,
      messageType: alert.messageType?.code || 'alert', supersedes: alert.messageType?.supersedes || [],
      eventName: alert.eventType?.name || '天气预警', eventCode: alert.eventType?.code || '',
      severity: alert.severity || 'unknown', colorCode: alert.color?.code || 'gray',
      color: { red: alert.color?.red ?? 128, green: alert.color?.green ?? 128, blue: alert.color?.blue ?? 128, alpha: alert.color?.alpha ?? 1 },
      effectiveTime: alert.effectiveTime, onsetTime: alert.onsetTime || undefined, expireTime: alert.expireTime,
      headline: alert.headline || alert.eventType?.name || '天气预警', description: alert.description || '',
      criteria: alert.criteria || undefined, instruction: alert.instruction || undefined, points: [],
    } satisfies OfficialWeatherAlert;
    if (!item.points.some(point => point.regionCode === regionCode)) item.points.push({ regionCode, regionName: region.name, coordinates: region.center });
    byId.set(alert.id, item);
  }
  return [...byId.values()].sort((a, b) =>
    officialSeverityRank[b.severity] - officialSeverityRank[a.severity]
    || Date.parse(a.expireTime) - Date.parse(b.expireTime));
}
