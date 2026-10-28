import type { Region, Warning } from '../shared/types';
import { severity } from '../shared/weather';

export type Point = [number, number];
export type WeatherMarker = { id: string; title: string; region: Region; warnings: Warning[]; anchor: Point; point: Point; count: number; highest: Warning; clustered: boolean };
export type WeatherSelection = { title: string; region: Region; warnings: Warning[] };
export type LabelBox = { x: number; y: number; width: number; height: number };
type Group = { id: string; region: Region; warnings: Warning[]; anchor: Point };
const compareRisk = (a: Warning, b: Warning) => severity[b.level] - severity[a.level] || a.id.localeCompare(b.id);

/** A day is not a location: cluster district locations, retaining every risk event exactly once. */
export function buildWeatherMarkers(options: {
  code: string; zoom: number; regions: Region[]; warnings: Warning[];
  project: (coord: Point) => Point | undefined; width: number; height: number; labels: LabelBox[];
}): WeatherMarker[] {
  const { code, zoom, regions, warnings, project, width, height, labels } = options;
  const byCode = new Map(regions.map(r => [r.adcode, r]));
  const national = code === '100000';
  const province = byCode.get(code)?.level === 'province';
  const level = national && zoom < 1.7 ? 'province' : (national && zoom < 2.8) || (province && zoom < 1.55) ? 'city' : 'district';
  const groups = new Map<string, Group>();
  // Administrative grouping changes with zoom; its representative is always a real event.
  for (const warning of [...warnings].sort(compareRisk)) {
    const regionCode = level === 'province' ? warning.provinceCode : level === 'city' ? warning.cityCode : warning.districtCode;
    const region = byCode.get(regionCode);
    if (!region) continue;
    const anchor = project(warning.location);
    if (!anchor || !anchor.every(Number.isFinite)) continue;
    if (anchor[0] < -10 || anchor[0] > width + 10 || anchor[1] < -10 || anchor[1] > height + 10) continue;
    const key = `${level}:${regionCode}`;
    const group = groups.get(key) || { id: key, region, warnings: [], anchor };
    group.warnings.push(warning); groups.set(key, group);
  }
  const items = [...groups.values()].sort((a, b) => a.id.localeCompare(b.id));
  // At the broadest level there is exactly one marker per affected province.
  const clusters: Group[][] = [];
  const visited = new Set<number>();
  for (let i = 0; i < items.length; i++) {
    if (visited.has(i)) continue;
    const members = [items[i]]; visited.add(i);
    if (level !== 'province' && zoom < 3.1) {
      for (let cursor = 0; cursor < members.length; cursor++) {
        for (let j = i + 1; j < items.length; j++) {
          if (!visited.has(j) && items[j].region.provinceCode === members[cursor].region.provinceCode
            && Math.hypot(items[j].anchor[0] - members[cursor].anchor[0], items[j].anchor[1] - members[cursor].anchor[1]) < 62) {
            members.push(items[j]); visited.add(j);
          }
        }
      }
    }
    clusters.push(members);
  }
  const placed: Point[] = [];
  const markerWidth = width > 600 ? 96 : 68;
  const markerHeight = width > 600 ? 64 : 44;
  return clusters.map(members => {
    const events = members.flatMap(member => member.warnings);
    const highest = [...events].sort(compareRisk)[0];
    const anchor = project(highest.location)!;
    const commonCity = events.every(w => w.cityCode === highest.cityCode);
    const region = members.length === 1 ? members[0].region : byCode.get(commonCity ? highest.cityCode : highest.provinceCode) || members[0].region;
    // Keep the first position exactly at the geographic anchor. Larger offsets
    // are considered only when a label or another marker blocks that anchor,
    // preserving a short visual relationship with the true location.
    const candidates: Point[] = [0, 12, 20, 28, 36, 52, 68, 84].flatMap(radius => radius === 0 ? [anchor] : Array.from({ length: 12 }, (_, i): Point => {
      const angle = (-Math.PI / 4) + i * Math.PI / 6;
      return [Math.max(50, Math.min(width - 50, anchor[0] + Math.cos(angle) * radius)), Math.max(32, Math.min(height - 32, anchor[1] + Math.sin(angle) * radius))];
    }));
    const score = (p: Point) => labels.filter(b => p[0] + markerWidth / 2 > b.x && p[0] - markerWidth / 2 < b.x + b.width && p[1] + markerHeight / 2 > b.y && p[1] - markerHeight / 2 < b.y + b.height).length * 500
      + placed.filter(other => Math.abs(p[0] - other[0]) < markerWidth + 6 && Math.abs(p[1] - other[1]) < markerHeight + 4).length * 10000
      + (p[0] > width - 75 && p[1] < 170 ? 1000 : 0)
      + (national && p[0] > width - 185 && p[1] > height - 215 ? 1000 : 0)
      + (p[0] - markerWidth / 2 < (width > 600 ? 235 : 175) && p[1] + markerHeight / 2 > height - (width > 600 ? 270 : 185) ? 3000 : 0)
      + Math.hypot(p[0] - anchor[0], p[1] - anchor[1]);
    const point = candidates.sort((a, b) => score(a) - score(b))[0]; placed.push(point);
    const count = new Set(events.map(w => w.districtCode)).size;
    return { id: members.map(m => m.id).join('|'), title: members.length === 1 ? region.name : `${region.name}周边`, region, warnings: events,
      anchor, point, count, highest, clustered: level !== 'district' || members.length > 1 };
  });
}
