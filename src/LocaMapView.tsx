import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { loadLocaSdk, type AMapApi, type AMapMap, type MapEvent, type Feature, type Source, type Layer, type Container } from './amap-loader';
import type { Metric, Region, RegionStat, Warning } from '../shared/types';
import { shortName } from './api';
import { buildWeatherMarkers, type LabelBox, type Point, type WeatherMarker, type WeatherSelection } from './weather-layout';
import { WeatherOverlay } from './WeatherOverlay';
import { ClaimsHeatOverlay } from './ClaimsHeatOverlay';
import { buildClaimsHeatPoints, heatAreaColor, heatBreaks, type HeatPoint } from './claims-heat';
import { nationalMainland, type MapGeometry } from './map-geometry';
import { SouthSeaInset } from './SouthSeaInset';
import type { MapHandle } from './map-handle';

type Props = {
  code: string; regions: RegionStat[]; metric: Metric; warnings: Warning[]; allRegions: Region[];
  heatVisible: boolean; weatherVisible: boolean; hoveredCode?: string;
  onSelect: (region: Region) => void; onHover: (code?: string) => void;
  onWeatherSelect: (selection: WeatherSelection) => void; busy: boolean;
};
const cache = new Map<string, MapGeometry>();

// Keep geographic bounds reusable for every supplied province/city, not only the pilot route.
function geographicBounds(geometry: MapGeometry): [Point, Point] {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const feature of geometry.features) {
    const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    for (const polygon of polygons) for (const ring of polygon) for (const [x, y] of ring) {
      west = Math.min(west, x); east = Math.max(east, x); south = Math.min(south, y); north = Math.max(north, y);
    }
  }
  if (![west, east, south, north].every(Number.isFinite)) throw new Error('当前地区缺少可用边界。');
  return [[west, south], [east, north]];
}
function lines(geometry: MapGeometry) {
  return { type: 'FeatureCollection', features: geometry.features.map(feature => ({
    type: 'Feature', properties: feature.properties,
    geometry: { type: 'MultiLineString', coordinates: (feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates).flat() },
  })) };
}

export const LocaMapView = forwardRef<MapHandle, Props>(function LocaMapView(props, ref) {
  const node = useRef<HTMLDivElement>(null);
  const runtime = useRef<{ api: AMapApi; map: AMapMap; loca: Container; polygon: Layer; outline: Layer } | null>(null);
  const sourceRefs = useRef<Source[]>([]);
  const current = useRef(props); current.current = props;
  const loadedCode = useRef('');
  const frame = useRef(0), cameraFrame = useRef(0), baseZoom = useRef(1);
  const renderedMap = useRef(false);
  const [sdkReady, setSdkReady] = useState(false);
  const [geometry, setGeometry] = useState<{ code: string; source: MapGeometry; display: MapGeometry }>();
  const [readyCode, setReadyCode] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [markers, setMarkers] = useState<WeatherMarker[]>([]);
  const [heatPoints, setHeatPoints] = useState<HeatPoint[]>([]);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const reduced = useRef(reducedMotion); reduced.current = reducedMotion;
  const publish = useRef(() => {});
  const fit = useRef(() => {});

  function animateCamera(region: Region, done?: () => void) {
    const map = runtime.current?.map;
    if (!map) { done?.(); return; }
    const cameraMap = map;
    cancelAnimationFrame(cameraFrame.current);
    const raw = cameraMap.getCenter();
    const startCenter: Point = Array.isArray(raw) ? raw : [raw.getLng(), raw.getLat()];
    const startZoom = cameraMap.getZoom();
    const start = performance.now();
    const expectedCode = current.current.code;
    function tick(now: number) {
      if (!runtime.current || current.current.code !== expectedCode) return;
      const progress = reduced.current ? 1 : Math.min(1, (now - start) / 720);
      const ease = progress < .5 ? 4 * progress ** 3 : 1 - Math.pow(-2 * progress + 2, 3) / 2;
      const center: Point = [
        startCenter[0] + (region.center[0] - startCenter[0]) * ease,
        startCenter[1] + (region.center[1] - startCenter[1]) * ease,
      ];
      cameraMap.setCenter(center, true);
      cameraMap.setZoom(Math.min(18, startZoom + 2.2 * ease), true);
      if (progress < 1) cameraFrame.current = requestAnimationFrame(tick);
      else done?.();
    }
    cameraFrame.current = requestAnimationFrame(tick);
  }

  // Both variants retain the same business navigation; camera fitting follows the selected region.
  useImperativeHandle(ref, () => ({
    zoom: delta => { const map = runtime.current?.map; if (map) map.setZoom(Math.max(2, Math.min(18, map.getZoom() + Math.log2(delta))), reduced.current); },
    reset: () => fit.current(),
    focus: region => { if (!current.current.busy) animateCamera(region, () => current.current.onSelect(region)); },
  }));
  publish.current = () => {
    const rt = runtime.current, element = node.current, p = current.current;
    if (!rt || !element || loadedCode.current !== p.code) return;
    const width = element.clientWidth, height = element.clientHeight;
    const project = (position: Point): Point => { const pixel = rt.map.lngLatToContainer(position); return [pixel.getX(), pixel.getY()]; };
    const labels: LabelBox[] = p.regions.map(region => { const [x, y] = project(region.center), width = shortName(region.name).length * 12; return { x: x - width / 2, y: y - 9, width, height: 18 }; });
    // AMap zoom is logarithmic; the existing clustering function takes a relative scale.
    const zoom = Math.max(.7, Math.pow(2, rt.map.getZoom() - baseZoom.current));
    setMarkers(buildWeatherMarkers({ code: p.code, zoom, regions: p.allRegions, warnings: p.warnings, project, width, height, labels }));
    setHeatPoints(buildClaimsHeatPoints(p.regions, p.metric, project, width, height));
  };
  function fitMap(immediately = true) {
    const rt = runtime.current;
    if (!rt || !geometry || geometry.code !== current.current.code || !node.current) return;
    const [sw, ne] = geographicBounds(geometry.display);
    const mobile = node.current.clientWidth < 600;
    rt.map.setRotation(0, true); rt.map.setPitch(mobile ? 25 : 38, true);
    if (!immediately) {
      const settled = () => {
        baseZoom.current = rt.map.getZoom();
        rt.map.off('moveend', settled);
        publish.current();
      };
      rt.map.on('moveend', settled);
    }
    rt.map.setBounds(new rt.api.Bounds(sw, ne), immediately, mobile ? [55, 140, 25, 25] : [65, 100, 70, 70]);
    if (immediately) { baseZoom.current = rt.map.getZoom(); publish.current(); }
  }
  fit.current = () => fitMap();

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => setReducedMotion(media.matches);
    media.addEventListener('change', changed); return () => media.removeEventListener('change', changed);
  }, []);
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    // The official loader handles asynchronous SDK readiness and reuses its script across A/B switches.
    const timeout = window.setTimeout(() => {
      disposed = true; setError('高德地图加载超时，请检查网络、Key 权限及域名配置后刷新页面。');
    }, 25000);
    void loadLocaSdk().then(({ AMap: api, Loca }) => {
      if (disposed || !node.current) return;
      const map = new api.Map(node.current, { viewMode: '3D', center: [104, 35], zoom: 4, pitch: 38,
        features: ['bg'], showLabel: false, mapStyle: 'amap://styles/whitesmoke', resizeEnable: true });
      const loca = new Loca.Container({ map });
      cleanup = () => { loca.destroy(); map.destroy(); runtime.current = null; };
      new Loca.AmbientLight({ color: '#fff', intensity: .8 }, loca);
      new Loca.DirectionalLight({ color: '#fff', intensity: .55, position: [0, -1, 1], target: [0, 0, 0] }, loca);
      const polygon = new Loca.PolygonLayer({ loca, zIndex: 20, depth: true, hasSide: true, acceptLight: true });
      const outline = new Loca.LineLayer({ loca, zIndex: 21 });
      runtime.current = { api, map, loca, polygon, outline };
      const schedule = () => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(() => publish.current()); };
      let hovered: string | undefined;
      let lastHit: { region: Region; code: string; point: Point } | undefined;
      const hit = (event: MapEvent) => {
        if (!event.pixel || current.current.busy || loadedCode.current !== current.current.code) return undefined;
        const feature = polygon.queryFeature([event.pixel.getX(), event.pixel.getY()]);
        return current.current.regions.find(region => region.adcode === String(feature?.properties.adcode));
      };
      const hover = (event: MapEvent) => {
        const region = hit(event), code = region?.adcode;
        lastHit = region && event.pixel ? { region, code: current.current.code, point: [event.pixel.getX(), event.pixel.getY()] } : undefined;
        if (code !== hovered) { hovered = code; current.current.onHover(code); }
      };
      const leave = () => { hovered = undefined; lastHit = undefined; current.current.onHover(undefined); };
      const click = (event: MapEvent) => {
        if (current.current.busy) return;
        // Hover styling rebuilds the GPU pick buffer; retain the hit at this exact cursor position.
        const cached = lastHit && lastHit.code === current.current.code && event.pixel &&
          Math.abs(event.pixel.getX() - lastHit.point[0]) < 2 && Math.abs(event.pixel.getY() - lastHit.point[1]) < 2 ? lastHit.region : undefined;
        const region = hit(event) || cached;
        if (region) animateCamera(region, () => current.current.onSelect(region));
      };
      const events: [string, (event: MapEvent) => void][] = [
        ['mapmove', schedule], ['zoomchange', schedule], ['moveend', schedule], ['zoomend', schedule],
        ['rotatechange', schedule], ['pitchchange', schedule], ['complete', schedule],
      ];
      events.forEach(([event, handler]) => map.on(event, handler));
      const element = node.current;
      const pointerEvent = (event: MouseEvent): MapEvent => {
        const rect = element.getBoundingClientRect();
        return { pixel: { getX: () => event.clientX - rect.left, getY: () => event.clientY - rect.top } };
      };
      let down: Point | undefined;
      const pointerDown = (event: PointerEvent) => { down = [event.clientX, event.clientY]; };
      const pointerMove = (event: PointerEvent) => { if (!event.buttons) hover(pointerEvent(event)); };
      const pointerClick = (event: MouseEvent) => {
        if (down && Math.hypot(event.clientX - down[0], event.clientY - down[1]) < 6) click(pointerEvent(event));
        down = undefined;
      };
      element.addEventListener('pointerdown', pointerDown);
      element.addEventListener('pointermove', pointerMove);
      element.addEventListener('pointerleave', leave);
      element.addEventListener('click', pointerClick);
      let resizeTimer = 0;
      const resize = () => {
        clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => { fit.current(); schedule(); }, 500);
      };
      window.addEventListener('resize', resize);
      cleanup = () => {
        window.removeEventListener('resize', resize); clearTimeout(resizeTimer);
        element.removeEventListener('pointerdown', pointerDown);
        element.removeEventListener('pointermove', pointerMove);
        element.removeEventListener('pointerleave', leave);
        element.removeEventListener('click', pointerClick);
        cancelAnimationFrame(frame.current); cancelAnimationFrame(cameraFrame.current); events.forEach(([event, handler]) => map.off(event, handler));
        loca.destroy(); sourceRefs.current.forEach(source => source.destroy()); sourceRefs.current = [];
        map.destroy(); runtime.current = null; loadedCode.current = '';
      };
      clearTimeout(timeout); setSdkReady(true);
    }).catch((reason: Error) => {
      clearTimeout(timeout); cleanup();
      if (!disposed) setError(reason.message);
    });
    return () => { disposed = true; clearTimeout(timeout); cleanup(); };
  }, []);

  useEffect(() => {
    if (!sdkReady) return;
    const controller = new AbortController();
    setError(''); setReadyCode(''); loadedCode.current = '';
    async function readGeometry() {
      try {
        let source = cache.get(props.code);
        if (!source) {
          const response = await fetch(`/maps/${props.code}.json`, { signal: controller.signal });
          if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('当前地区暂无下一级区划资源，可返回上一级查看。');
          source = await response.json() as MapGeometry; cache.set(props.code, source);
        }
        if (!controller.signal.aborted) setGeometry({ code: props.code, source, display: props.code === '100000' ? nationalMainland(source) : source });
      } catch (reason) { if (!controller.signal.aborted) setError((reason as Error).message); }
    }
    void readGeometry(); return () => controller.abort();
  }, [props.code, sdkReady, retry]);

  useEffect(() => {
    const rt = runtime.current, Loca = window.Loca;
    if (!rt || !Loca || !geometry || geometry.code !== props.code) return;
    try {
      // Full source includes offshore islands; only initial camera fitting uses the mainland envelope.
      const source = new Loca.GeoJSONSource({ data: geometry.source });
      const outlineSource = new Loca.GeoJSONSource({ data: lines(geometry.source) });
      rt.polygon.setSource(source); rt.outline.setSource(outlineSource);
      sourceRefs.current.forEach(old => old.destroy()); sourceRefs.current = [source, outlineSource];
      loadedCode.current = props.code; setReadyCode(props.code);
      fitMap(!renderedMap.current); renderedMap.current = true;
    } catch { setError('行政区图层初始化失败，请返回现有效果并检查高德配置。'); }
  }, [geometry, props.code]);

  useEffect(() => {
    const rt = runtime.current;
    if (!rt || readyCode !== props.code) return;
    const districtHeat = props.regions.length > 0 && props.regions.every(region => region.level === 'district');
    const breaks = heatBreaks(props.regions, props.metric);
    const thickness = props.code === '100000' ? 12000 : props.allRegions.find(r => r.adcode === props.code)?.level === 'province' ? 1000 : 200;
    try {
      rt.polygon.setStyle({
        topColor: (_index: number, feature: Feature) => {
          const region = props.regions.find(item => item.adcode === String(feature.properties.adcode));
          if (String(feature.properties.adcode) === props.hoveredCode) return '#cce7fb';
          return districtHeat && props.heatVisible && region ? heatAreaColor(props.metric === 'amount' ? (region.paidFen ?? 0) : (region.count ?? 0), breaks) : '#e9f2fa';
        },
        sideTopColor: '#88c9f8', sideBottomColor: '#4c82b3', altitude: 0, height: thickness,
        label: { text: { content: (_index: number, feature: Feature) => shortName(String(feature.properties.name || '')),
          style: { fillColor: '#144a7c', strokeColor: '#fff', strokeWidth: 2, fontSize: 12 } } },
      });
      rt.outline.setStyle({ color: '#8eafc2', lineWidth: 1.2, altitude: thickness + 1 });
      rt.polygon.show(); rt.outline.show(); rt.loca.requestRender(); publish.current();
    } catch { setError('高德图层绘制失败，可切回现有效果。'); }
  }, [readyCode, props.code, props.regions, props.metric, props.heatVisible, props.hoveredCode, props.allRegions]);
  useEffect(() => { publish.current(); }, [props.warnings, props.weatherVisible]);

  return <div className="loca-map-container" data-testid="loca-map" data-region-code={props.code}>
    <div ref={node} className="loca-map-canvas" role="img" aria-label="高德 Loca 2.0 三维行政区地图，可通过右侧列表下钻。" />
    <ClaimsHeatOverlay points={heatPoints} visible={props.heatVisible && readyCode === props.code && !props.busy && !error && !(props.regions.length > 0 && props.regions.every(region => region.level === 'district'))} />
    {props.code === '100000' && readyCode === props.code && geometry && !error && <SouthSeaInset geometry={geometry.source} onSelect={() => {
      const hainan = props.regions.find(region => region.adcode === '460000'); if (hainan && !props.busy) props.onSelect(hainan);
    }} />}
    <WeatherOverlay markers={markers} visible={props.weatherVisible && readyCode === props.code && !props.busy && !error} reducedMotion={reducedMotion} onSelect={props.onWeatherSelect} />
    {error ? <div className="map-status map-error loca-error" role="alert"><strong>高德地图暂未可用</strong><span>{error}</span><small>可以随时切回“现有效果”，继续查看理赔与天气。</small>{sdkReady ? <button onClick={() => setRetry(value => value + 1)}>重试</button> : <button onClick={() => window.location.reload()}>刷新页面</button>}</div>
      : (readyCode !== props.code && !renderedMap.current) && <div className="map-status" role="status"><span className="spinner" />{sdkReady ? '正在加载行政区与数据…' : '正在加载高德地图…'}</div>}
  </div>;
});
