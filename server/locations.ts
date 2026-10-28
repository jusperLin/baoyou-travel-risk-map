import type { Registry, Region } from '../shared/types.js';

// Source vocabulary maps to the pinned boundary dictionary, never phone area codes.
const aliases: Record<string, string> = { 天津: '天津市', 襄樊市: '襄阳市', 日喀则地区: '日喀则市', 林芝地区: '林芝市', 那曲地区: '那曲市', 山南地区: '山南市', 昌都地区: '昌都市', 密云县: '密云区', 武隆县: '武隆区', 荷泽市: '菏泽市' };
const outsideMainland = new Set(['香港', '香港特别行政区', '澳门', '澳门特别行政区', '台湾', '台湾省']);
const foreignNames = new Set(['马尔代夫', '韩国', '西班牙', '印度尼西亚', '新加坡', '印度', '俄罗斯']);
export type LocationResult = { scope: 'mainland' | 'excluded' | 'unknown'; provinceCode?: string; cityCode?: string; districtCode?: string; issue?: string; method: 'code' | 'name' | 'alias' | 'unresolved' };

export function createLocationResolver(registry: Registry) {
  const regions = [...registry.provinces, ...registry.cities, ...registry.districts];
  function codes(region: Region): LocationResult {
    return { scope: 'mainland', provinceCode: region.provinceCode,
      ...(region.level !== 'province' && region.cityCode ? { cityCode: region.cityCode } : {}),
      ...(region.level === 'city' ? { cityCode: region.adcode } : {}),
      ...(region.level === 'district' ? { districtCode: region.adcode } : {}), method: 'name' };
  }
  return (text: string, adcode?: string): LocationResult => {
    const parts = text.trim().split(/\s*[-/＞>]\s*/).filter(Boolean);
    const prefix = ['境内', '境外'].includes(parts[0]) ? parts.shift() : undefined;
    if (outsideMainland.has(parts[0]) || prefix === '境外' || foreignNames.has(parts[0])) return { scope: 'excluded', method: 'name' };
    if (adcode) {
      const region = regions.find(r => r.adcode === adcode);
      if (!region) return { scope: 'unknown', method: 'unresolved', issue: '行政区划代码不存在' };
      if (['710000', '810000', '820000'].includes(region.provinceCode)) return { scope: 'excluded', method: 'code' };
      const named = parts.map(p => aliases[p] || p);
      const province = registry.provinces.find(p => named.includes(p.name));
      if ((province && province.adcode !== region.provinceCode) || (named.length && named.at(-1) !== region.name)) return { scope: 'unknown', method: 'unresolved', issue: '地区名称与代码冲突' };
      return { ...codes(region), method: 'code' };
    }
    if (!parts.length) return { scope: 'unknown', method: 'unresolved', issue: '出险地点缺失，不能推定境内' };
    const normalized = parts.map(p => aliases[p] || p);
    const aliased = normalized.some((p, i) => p !== parts[i]);
    const province = registry.provinces.find(p => p.name === normalized[0]);
    if (province) {
      const leaf = normalized.at(-1)!;
      if (leaf === province.name) return { ...codes(province), method: aliased ? 'alias' : 'name' };
      const matches = regions.filter(r => r.name === leaf && r.provinceCode === province.adcode);
      const middleCity = normalized.length > 2 ? registry.cities.find(c => c.provinceCode === province.adcode && c.name === normalized[1]) : undefined;
      const match = matches.length === 1 ? matches[0] : undefined;
      if (match && (normalized.length <= 2 || (middleCity && match.cityCode === middleCity.adcode))) return { ...codes(match), method: aliased ? 'alias' : 'name', ...(aliased ? { issue: '旧地名或错字映射待复核' } : {}) };
      return { ...codes(province), method: 'unresolved', issue: '下级地区未明确，仅保留已知省份' };
    }
    const matches = regions.filter(r => r.name === normalized.at(-1));
    if (matches.length === 1 && parts.length === 1) return { ...codes(matches[0]), method: aliased ? 'alias' : 'name' };
    return { scope: 'unknown', method: 'unresolved', issue: '地区无法唯一匹配，需补上级地区' };
  };
}
