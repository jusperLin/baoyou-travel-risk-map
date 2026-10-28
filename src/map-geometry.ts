export type MapGeometry = {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: { name: string; adcode?: string | number; centroid?: [number, number]; [key: string]: unknown };
    geometry: { type: 'MultiPolygon'; coordinates: number[][][][] } | { type: 'Polygon'; coordinates: number[][][] };
  }[];
};

import { isMainlandProvinceCode } from '../shared/mainland';

function polygons(feature: MapGeometry['features'][number]) {
  return feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
}

// Keep the source coordinates intact. Southern island polygons and the maritime
// boundary are shown in the inset, instead of shrinking the national overview.
export function nationalMainland(source: MapGeometry): MapGeometry {
  return { ...source, features: source.features.filter(f => f.properties.name).map(feature => ({
    ...feature,
    geometry: { type: 'MultiPolygon' as const, coordinates: polygons(feature).filter(polygon => polygon[0].every(point => point[1] >= 18)) },
  })).filter(feature => feature.geometry.coordinates.length > 0) };
}

export function commercialMainland(source: MapGeometry): MapGeometry {
  return nationalMainland({
    ...source,
    features: source.features.filter(feature => isMainlandProvinceCode(String(feature.properties.adcode))),
  });
}

export function insetPath(feature: MapGeometry['features'][number]): string {
  return polygons(feature).map(polygon => polygon.map(ring => ring.map(([x, y], i) =>
    `${i ? 'L' : 'M'}${((x - 104) * 6).toFixed(2)},${((25 - y) * 6).toFixed(2)}`
  ).join(' ') + 'Z').join(' ')).join(' ');
}
