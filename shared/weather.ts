import type { Region, Warning } from './types.js';

export const severity: Record<Warning['level'], number> = { 蓝色: 1, 黄色: 2, 橙色: 3, 红色: 4 };
export const riskNames: Record<Warning['kind'], string> = { rain: '暴雨', storm: '雷电', wind: '大风', snow: '暴雪', fog: '大雾', typhoon: '台风' };
export const riskAdvice: Record<Warning['kind'], string> = {
  rain: '行前核实降雨与道路情况，避开低洼积水和涉水活动，准备可调整的备用行程。',
  storm: '关注临近雷电预警，避免山脊、水面和开阔地停留，优先安排室内活动。',
  wind: '核实高空、索道及水上项目开放状态，检查临时设施和团体集合地点。',
  snow: '提前核实道路积雪与交通停运信息，为车辆、保暖和行程延误准备备选方案。',
  fog: '关注能见度、航班与高速通行信息，为接驳和集合预留时间。',
  typhoon: '关注官方台风路径与停航通告，评估沿海行程调整，及时核实住宿和交通安排。',
};
export function warningsForRegion(warnings: Warning[], region: Region) {
  return warnings.filter(w => region.level === 'province' ? w.provinceCode === region.adcode : region.level === 'city' ? w.cityCode === region.adcode : w.districtCode === region.adcode);
}
export function riskCalendar(warnings: Warning[], dates: string[]) {
  return dates.map(date => {
    const events = warnings.filter(w => w.riskDates.includes(date));
    const highest = [...events].sort((a, b) => severity[b.level] - severity[a.level] || a.id.localeCompare(b.id))[0];
    return { date, events, highest, kinds: [...new Set(events.map(w => w.kind))] };
  });
}
export function riskDurations(warnings: Warning[], dates: string[]) {
  return [...new Set(warnings.map(w => w.kind))].map(kind => {
    const days = dates.filter(date => warnings.some(w => w.kind === kind && w.riskDates.includes(date)));
    let current = 0, consecutive = 0;
    for (const date of dates) { current = days.includes(date) ? current + 1 : 0; consecutive = Math.max(current, consecutive); }
    return { kind, days: days.length, consecutive, advice: riskAdvice[kind] };
  });
}
export function activeRisks(warnings: Warning[], dates: string[], now: number) {
  return warnings.filter(w => Date.parse(w.expiresAt) > now && w.riskDates.some(d => dates.includes(d)));
}
