import AMapLoader from '@amap/amap-jsapi-loader';
import type { Point } from './weather-layout';

export type Pixel = { getX: () => number; getY: () => number };
export type MapEvent = { pixel?: Pixel };
export type AMapMap = {
  on: (event: string, handler: (event: MapEvent) => void) => void;
  off: (event: string, handler: (event: MapEvent) => void) => void;
  destroy: () => void;
  setZoom: (zoom: number, immediately?: boolean) => void; getZoom: () => number;
  setCenter: (center: Point, immediately?: boolean) => void;
  getCenter: () => Point | { getLng: () => number; getLat: () => number };
  setBounds: (bounds: unknown, immediately: boolean, padding: number[]) => void;
  setPitch: (pitch: number, immediately?: boolean) => void;
  setRotation: (rotation: number, immediately?: boolean) => void;
  lngLatToContainer: (position: Point) => Pixel;
};
export type AMapApi = { Map: new (element: HTMLElement, options: Record<string, unknown>) => AMapMap; Bounds: new (sw: Point, ne: Point) => unknown };
export type Feature = { properties: Record<string, unknown> };
export type Source = { destroy: () => void };
export type Layer = { setSource: (source: Source) => void; setStyle: (style: Record<string, unknown>) => void; queryFeature: (position: Point) => Feature | undefined; hide: () => void; show: () => void };
export type Container = { destroy: () => void; requestRender: () => void };
export type LocaApi = {
  Container: new (options: { map: AMapMap }) => Container;
  GeoJSONSource: new (options: { data: unknown }) => Source;
  PolygonLayer: new (options: Record<string, unknown>) => Layer;
  LineLayer: new (options: Record<string, unknown>) => Layer;
  AmbientLight: new (options: Record<string, unknown>, loca: Container) => unknown;
  DirectionalLight: new (options: Record<string, unknown>, loca: Container) => unknown;
};
declare global { interface Window { Loca?: LocaApi; _AMapSecurityConfig?: { securityJsCode?: string }; } }

let sdkPromise: Promise<{ AMap: AMapApi; Loca: LocaApi }> | undefined;

export function loadLocaSdk(): Promise<{ AMap: AMapApi; Loca: LocaApi }> {
  // StrictMode and A/B remounts must share the loader's in-flight Loca request.
  return sdkPromise ??= initializeSdk();
}

async function initializeSdk(): Promise<{ AMap: AMapApi; Loca: LocaApi }> {
  const key = import.meta.env.VITE_AMAP_KEY?.trim();
  const securityJsCode = import.meta.env.VITE_AMAP_SECURITY_JSCODE?.trim();
  if (!key || !securityJsCode) throw new Error('尚未配置高德 Web 端 Key 和安全密钥，暂时无法展示高德地图。');
  window._AMapSecurityConfig = { securityJsCode };
  try {
    const AMap = await AMapLoader.load({ key, version: '2.0', Loca: { version: '2.0' } }) as AMapApi;
    if (!window.Loca) throw new Error('Loca unavailable');
    return { AMap, Loca: window.Loca };
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
    const code = message.match(/\b(?:INVALID|USERKEY|SERVICE|DAILY|INSUFFICIENT|IP|USER)_+[A-Z_]+\b/)?.[0];
    // SDK error messages can contain request URLs with credentials. Do not expose them.
    throw new Error(`高德地图加载失败${code ? `（${code}）` : ''}，请检查网络、Key 权限及域名配置后刷新页面。`);
  }
}
