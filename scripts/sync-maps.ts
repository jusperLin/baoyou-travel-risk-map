import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { Registry, Region } from '../shared/types.js';

const base = 'https://geo.datav.aliyun.com/areas_v3/bound/';
const registry: Registry = { provinces: [], cities: [], districts: [] };
const assets: { file: string; source: string; sha256: string; bytes: number }[] = [];
const unavailable: string[] = [];
await mkdir('public/maps', { recursive: true });
type Feature = { type: 'Feature'; properties: { adcode: number; name: string; level?: string; center?: [number, number]; centroid?: [number, number] }; geometry: unknown };
type Collection = { type: 'FeatureCollection'; features: Feature[] };
async function download(code: string): Promise<Collection | null> {
  const source = `${base}${code}_full.json`;
  let text: string | undefined;
  try { text = await readFile(`public/maps/${code}.json`, 'utf8'); } catch { /* Download missing assets. */ }
  if (!text) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(source, { signal: AbortSignal.timeout(30000) });
        if (response.status === 404) { unavailable.push(code); return null; }
        if (!response.ok) throw new Error(`${source}: ${response.status}`);
        text = await response.text(); break;
      } catch (error) { if (attempt === 2) throw error; }
    }
    await writeFile(`public/maps/${code}.json`, text!);
  }
  const data = JSON.parse(text!) as Collection;
  if (data.type !== 'FeatureCollection' || !data.features.length) throw new Error(`Invalid GeoJSON: ${code}`);
  assets.push({ file: `maps/${code}.json`, source, sha256: createHash('sha256').update(text!).digest('hex'), bytes: Buffer.byteLength(text!) });
  return data;
}
function region(feature: Feature, parentCode: string, provinceCode: string, cityCode?: string): Region {
  const p = feature.properties;
  return { adcode: String(p.adcode), name: p.name, parentCode, provinceCode, cityCode,
    level: p.level === 'district' ? 'district' : p.level === 'province' ? 'province' : 'city', center: p.center || p.centroid || [104, 35] };
}
function valid(feature: Feature) { return /^\d{6}$/.test(String(feature.properties.adcode)) && !!feature.properties.name && feature.properties.adcode !== 100000; }
async function pool<T>(items: T[], action: (item: T) => Promise<void>) {
  let cursor = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (cursor < items.length) await action(items[cursor++]); }));
}
const national = (await download('100000'))!;
for (const feature of national.features.filter(valid)) {
  const code = String(feature.properties.adcode);
  registry.provinces.push({ ...region(feature, '100000', code), level: 'province', direct: false });
}
await pool(registry.provinces, async (province) => {
  const data = await download(province.adcode);
  if (!data) return;
  for (const feature of data.features.filter(valid)) {
    const item = region(feature, province.adcode, province.adcode);
    if (item.adcode === province.adcode) continue;
    if (item.level === 'district') {
      item.cityCode = province.adcode;
      registry.districts.push(item);
    } else {
      item.level = 'city'; item.cityCode = item.adcode;
      registry.cities.push(item);
    }
  }
  province.direct = !registry.cities.some(c => c.provinceCode === province.adcode);
});
await pool(registry.cities, async (city) => {
  const data = await download(city.adcode);
  if (!data) return;
  for (const feature of data.features.filter(valid)) {
    if (String(feature.properties.adcode) === city.adcode) continue;
    registry.districts.push({ ...region(feature, city.adcode, city.provinceCode, city.adcode), level: 'district' });
  }
});
for (const list of [registry.provinces, registry.cities, registry.districts]) list.sort((a, b) => a.adcode.localeCompare(b.adcode));
await writeFile('public/maps/regions.json', JSON.stringify(registry));
await writeFile('public/maps/manifest.json', JSON.stringify({ retrievedAt: new Date().toISOString(), reviewStatus: 'Commercial authorization and map review pending. Local evaluation only.', unavailable, assets }, null, 2));
console.log(`${registry.provinces.length} provinces, ${registry.cities.length} cities, ${registry.districts.length} districts. Unavailable: ${unavailable.join(', ')}`);
