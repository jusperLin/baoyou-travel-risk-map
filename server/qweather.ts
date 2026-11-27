import type { ForecastDay, OfficialWeatherAlert, Weather } from '../shared/types.js';
import { registry } from './data.js';

type QWeatherDay = {
  forecastStartTime: string;
  forecastEndTime: string;
  temperatureMax: { value: number };
  temperatureMin: { value: number };
  daytime: { condition: { text: string; code: string }; wind: { scale: number } };
  nighttime?: { condition: { text: string } };
};
type QWeatherResponse = { metadata?: { attributions?: string[] }; days?: QWeatherDay[] };
type QWeatherAlertResponse = { metadata?: { attributions?: string[]; zeroResult?: boolean }; alerts?: QWeatherAlert[] };
export type QWeatherAlert = {
  id: string; senderName?: string; issuedTime: string; messageType?: { code?: string; supersedes?: string[] };
  eventType?: { name?: string; code?: string }; severity?: OfficialWeatherAlert['severity'];
  color?: { code?: string; red?: number; green?: number; blue?: number; alpha?: number };
  effectiveTime: string; onsetTime?: string; expireTime: string; headline?: string; description?: string;
  criteria?: string; instruction?: string;
};

function iconFor(day: QWeatherDay): ForecastDay['icon'] {
  const code = Number(day.daytime.condition.code);
  if (code === 100) return 'sun';
  if (code >= 200 && code < 300) return 'wind';
  if (code >= 300 && code < 400) return code >= 302 && code <= 304 ? 'storm' : 'rain';
  if (code >= 400 && code < 500) return 'snow';
  if (code >= 500 && code < 600) return 'fog';
  return 'cloud';
}

export function createQWeatherForecast(config?: { apiHost?: string; apiKey?: string; fetchImpl?: typeof fetch; now?: () => Date }) {
  const apiHost = config?.apiHost ?? process.env.QWEATHER_API_HOST;
  const apiKey = config?.apiKey ?? process.env.QWEATHER_API_KEY;
  if (!apiHost && !apiKey) return undefined;
  if (!apiHost || !apiKey) throw new Error('和风天气需同时配置 QWEATHER_API_HOST 和 QWEATHER_API_KEY。');
  const host = new URL(`https://${apiHost}`);
  if (host.protocol !== 'https:' || host.hostname !== apiHost || !host.hostname.endsWith('.qweatherapi.com')) {
    throw new Error('QWEATHER_API_HOST 必须是和风天气控制台提供的专属 API Host。');
  }
  const fetchImpl = config?.fetchImpl ?? fetch;
  const now = config?.now ?? (() => new Date());
  const lastSuccessful = new Map<string, Weather>();

  return async (cityCode: string): Promise<Weather> => {
    const region = [...registry.provinces, ...registry.cities, ...registry.districts].find(item => item.adcode === cityCode);
    if (!region) throw new Error('地区不存在。');
    const [longitude, latitude] = region.center;
    const url = new URL(`/weather/v1/daily/${latitude.toFixed(2)}/${longitude.toFixed(2)}`, host);
    url.searchParams.set('days', '7');
    url.searchParams.set('localTime', 'true');
    try {
      const response = await fetchImpl(url, {
        headers: { 'X-QW-Api-Key': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`和风天气返回 ${response.status}。`);
      const payload = await response.json() as QWeatherResponse;
      if (!Array.isArray(payload.days) || payload.days.length === 0) throw new Error('和风天气未返回有效预报。');
      const fetchedAt = now().toISOString();
      const days: ForecastDay[] = payload.days.slice(0, 7).map(day => ({
        date: day.forecastStartTime.slice(0, 10),
        condition: day.daytime.condition.text,
        icon: iconFor(day),
        min: Math.round(day.temperatureMin.value),
        max: Math.round(day.temperatureMax.value),
        wind: `${day.daytime.wind.scale}级`,
        conditionCode: day.daytime.condition.code,
        windScale: day.daytime.wind.scale,
      }));
      const lastDay = payload.days[Math.min(payload.days.length, 7) - 1];
      const weather: Weather = {
        source: '天气服务由和风天气驱动',
        sourceUrl: 'https://www.qweather.com',
        attributions: payload.metadata?.attributions || [],
        forecastLocation: `${region.name}代表坐标附近（${longitude.toFixed(2)}, ${latitude.toFixed(2)}）`,
        issuedAt: fetchedAt,
        fetchedAt,
        expiresAt: lastDay.forecastEndTime,
        stale: false,
        warnings: [],
        days,
        cityCode,
        riskWindow: days.map(day => day.date),
      };
      lastSuccessful.set(cityCode, weather);
      return weather;
    } catch (error) {
      const previous = lastSuccessful.get(cityCode);
      const observedAt = now();
      const usableCache = previous && Date.parse(previous.expiresAt) > observedAt.getTime();
      console.warn(JSON.stringify({ event: 'weather_refresh_failure', feed: 'city_forecast', cityCode, reusedCache: !!usableCache, observedAt: observedAt.toISOString() }));
      if (usableCache) return { ...previous, stale: true };
      throw error;
    }
  };
}

export function createQWeatherAlert(config?: { apiHost?: string; apiKey?: string; fetchImpl?: typeof fetch; now?: () => Date }) {
  const apiHost = config?.apiHost ?? process.env.QWEATHER_API_HOST;
  const apiKey = config?.apiKey ?? process.env.QWEATHER_API_KEY;
  if (!apiHost && !apiKey) return undefined;
  if (!apiHost || !apiKey) throw new Error('和风天气需同时配置 QWEATHER_API_HOST 和 QWEATHER_API_KEY。');
  const host = new URL(`https://${apiHost}`);
  if (host.protocol !== 'https:' || host.hostname !== apiHost || !host.hostname.endsWith('.qweatherapi.com')) throw new Error('QWEATHER_API_HOST 必须是和风天气控制台提供的专属 API Host。');
  const fetchImpl = config?.fetchImpl ?? fetch;
  return async (cityCode: string): Promise<{ alerts: QWeatherAlert[]; attributions: string[] }> => {
    const region = [...registry.provinces, ...registry.cities, ...registry.districts].find(item => item.adcode === cityCode);
    if (!region) throw new Error('地区不存在。');
    const [longitude, latitude] = region.center;
    const url = new URL(`/weatheralert/v1/current/${latitude.toFixed(2)}/${longitude.toFixed(2)}`, host);
    url.searchParams.set('localTime', 'true');
    const response = await fetchImpl(url, { headers: { 'X-QW-Api-Key': apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`和风天气预警返回 ${response.status}。`);
    const payload = await response.json() as QWeatherAlertResponse;
    return { alerts: Array.isArray(payload.alerts) ? payload.alerts : [], attributions: payload.metadata?.attributions || [] };
  };
}
