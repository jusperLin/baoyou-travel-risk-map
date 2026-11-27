import { CLAIM_TYPES, type Claim, type Registry, type Snapshot, type Weather, type Warning } from '../shared/types.js';
import regionData from '../public/maps/regions.json';

export const registry = regionData as Registry;
export function dateInShanghai(date = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date); }
export function offsetDate(date: string, offset: number) { return new Date(Date.parse(`${date}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10); }
export const today = dateInShanghai();
export const yesterday = offsetDate(today, -1);
const areasWithoutDemo = new Set(['710000', '810000', '820000', '540000']);
function random(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

export function createDemoSnapshot(asOfDate = today): Snapshot {
  const latestDate = offsetDate(asOfDate, -1);
  const claims: Claim[] = [];
  for (const city of registry.districts) {
    if (areasWithoutDemo.has(city.provinceCode)) continue;
    const next = random(Number(city.adcode));
    const coastal = ['330000', '440000', '320000', '510000', '370000'].includes(city.provinceCode);
    // Keep the demo dense enough for the default 30-day view to show provincial differences.
    const count = Math.floor(next() * 18) + (coastal ? 42 : 12);
    for (let i = 0; i < count; i++) {
      const typeIndex = Math.floor(next() * CLAIM_TYPES.length);
      const amount = Math.round((500 + next() ** 3 * (typeIndex === 1 ? 350000 : 80000)) * 100);
      const decision = next() < .11 ? 'denied' : next() < .04 ? 'pending' : 'paid';
      claims.push({ id: `DEMO-${city.adcode}-${String(i + 1).padStart(4, '0')}`, districtCode: city.adcode,
        type: CLAIM_TYPES[typeIndex], occurredOn: offsetDate(latestDate, -Math.floor(next() * 45)), paidFen: decision === 'paid' ? amount : 0, decision });
    }
  }
  return { updatedAt: `${asOfDate}T06:00:00+08:00`, source: '虚拟理赔数据 · 非真实业务记录', claims };
}

const warningSeeds: [string, Warning['kind'], Warning['level']][] = [
  ['330100', 'storm', '橙色'], ['330100', 'rain', '红色'],
  ['330200', 'typhoon', '红色'], ['440100', 'rain', '红色'],
  ['440300', 'typhoon', '橙色'], ['510100', 'rain', '黄色'],
  ['350100', 'wind', '橙色'], ['320100', 'storm', '黄色'],
  ['370200', 'fog', '橙色'], ['230100', 'snow', '红色'],
];
const names = { rain: '暴雨', storm: '雷电', wind: '大风', typhoon: '台风', fog: '大雾', snow: '暴雪' };
export function createDemoWeather(cityCode?: string, asOfDate = today): Weather {
  const riskWindow = Array.from({ length: 7 }, (_, i) => offsetDate(asOfDate, i));
  const warnings: Warning[] = warningSeeds.flatMap(([code, kind, level], seedIndex) => {
    const city = registry.cities.find(c => c.adcode === code)!;
    return registry.districts.filter(d => d.cityCode === code).slice(0, 4).map((district, i) => {
      const firstDay = seedIndex % 3;
      const dates = riskWindow.filter((_, day) => day >= firstDay && day <= firstDay + 2 + seedIndex % 3 && (day + i) % 4 !== 3);
      return {
        id: 'demo-risk-' + seedIndex + '-' + district.adcode,
        cityCode: code, cityName: city.name, provinceCode: city.provinceCode,
        districtCode: district.adcode, districtName: district.name,
        location: district.center, kind, level, riskDates: dates,
        title: names[kind] + level + '风险情景',
        issuedAt: today + 'T06:00:00+08:00', expiresAt: dates.at(-1) + 'T23:59:59+08:00',
        description: district.name + '未来七天可能受' + names[kind] + '影响（虚拟情景，不是官方预警）。',
      };
    });
  }).filter(w => !cityCode || w.cityCode === cityCode || w.provinceCode === cityCode || w.districtCode === cityCode);
  const next = random(Number(cityCode || 330100));
  const conditions = [['多云', 'cloud'], ['晴', 'sun'], ['小雨', 'rain'], ['雷阵雨', 'storm'], ['大风', 'wind']] as const;
  return {
    source: '虚拟天气数据 · 不用于出行决策', issuedAt: `${asOfDate}T06:00:00+08:00`, fetchedAt: `${asOfDate}T06:00:00+08:00`,
    expiresAt: `${riskWindow[6]}T23:59:59+08:00`, stale: false, cityCode, warnings, riskWindow,
    days: cityCode ? Array.from({ length: 7 }, (_, i) => {
      const [condition, icon] = conditions[Math.floor(next() * conditions.length)];
      const min = 18 + Math.floor(next() * 6);
      return { date: offsetDate(today, i), condition, icon, min, max: min + 5 + Math.floor(next() * 4), wind: `${Math.floor(next() * 3) + 2}–${Math.floor(next() * 2) + 5}级` };
    }) : [],
  };
}
