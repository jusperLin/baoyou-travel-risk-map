import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import mapboxgl, {
  type ExpressionSpecification,
  type GeoJSONSource,
  type Map as MapboxMap,
  type MapLayerMouseEvent,
} from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { Metric, Region, RegionStat, Warning } from '../shared/types';
import { shortName } from './api';
import { buildMapboxAreaData } from './mapbox-areas';
import { commercialMainland, nationalMainland, type MapGeometry } from './map-geometry';
import { applyMapboxLightTheme } from './mapbox-theme';
import { applyMapboxLanguage, type MapboxLanguage } from './mapbox-language';
import type { MapHandle } from './MapView';

type Props = {
  code: string; regions: RegionStat[]; allRegions: Region[]; warnings: Warning[]; metric: Metric;
  heatVisible: boolean; weatherVisible: boolean; hoveredCode?: string;
  canNavigate?: boolean; commercial?: boolean; language: MapboxLanguage;
  rotationPaused: boolean;
  onSelect: (region: Region) => void; onHover: (code?: string) => void;
  busy: boolean;
};
type LoadedGeometry = { code: string; source: MapGeometry; display: MapGeometry };
type MapboxData = Parameters<GeoJSONSource['setData']>[0];
type Point = [number, number];
type LabelCollection = { type: 'FeatureCollection'; features: { type: 'Feature'; geometry: { type: 'Point'; coordinates: Point }; properties: { label: string } }[] };

const areaSourceId = 'claim-regions';
const labelSourceId = 'region-labels';
const fillLayerId = 'claim-region-fill';
const hoverLayerId = 'claim-region-hover';
const labelLayerId = 'claim-region-labels';
const geometryCache = new Map<string, MapGeometry>();
const emptyCollection = { type: 'FeatureCollection', features: [] } as MapboxData;
const homeCamera = { center: [105, 25] as [number, number], zoom: 1.7, bearing: 0, pitch: 0 };

function boundsOf(geometry: MapGeometry): [[number, number], [number, number]] {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  function walk(value: unknown) {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === 'number' && typeof value[1] === 'number') {
      west = Math.min(west, value[0]); east = Math.max(east, value[0]);
      south = Math.min(south, value[1]); north = Math.max(north, value[1]);
    } else value.forEach(walk);
  }
  geometry.features.forEach(feature => walk(feature.geometry.coordinates));
  if (![west, east, south, north].every(Number.isFinite)) throw new Error('当前地区缺少可用边界。');
  return [[west, south], [east, north]];
}

function labelCollection(geometry: MapGeometry): LabelCollection {
  return {
    type: 'FeatureCollection',
    features: geometry.features.flatMap(feature => {
      const position = (feature.properties.centroid || feature.properties.center) as Point | undefined;
      if (!position || !position.every(Number.isFinite)) return [];
      return [{ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: position },
        properties: { label: shortName(feature.properties.name) } }];
    }),
  };
}

export const MapboxMapView = forwardRef<MapHandle, Props>(function MapboxMapView(props, ref) {
  const node = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapboxMap | null>(null);
  const spinGlobeRef = useRef<(() => void) | null>(null);
  const rotationControlRef = useRef<((paused: boolean) => void) | null>(null);
  const current = useRef(props); current.current = props;
  const geometryRef = useRef<LoadedGeometry | undefined>(undefined);
  const loadedCode = useRef('');
  const cameraTargetCode = useRef('');
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const reducedMotion = useRef(prefersReducedMotion);
  reducedMotion.current = prefersReducedMotion;
  const [mapReady, setMapReady] = useState(false);
  const [geometry, setGeometry] = useState<LoadedGeometry>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  function setHighlighted(code?: string) {
    const map = mapRef.current;
    if (!map || !map.getLayer(hoverLayerId)) return;
    map.setFilter(hoverLayerId, ['==', ['get', 'adcode'], code ? Number(code) : -1]);
  }

  function animateHome() {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ ...homeCamera, duration: reducedMotion.current ? 0 : 700, essential: true });
  }

  function fitGeometry(value: LoadedGeometry) {
    const map = mapRef.current;
    if (!map) return;
    if (value.code === '100000') { animateHome(); return; }
    fitBounds(boundsOf(value.display));
  }

  function fitBounds(bounds: [[number, number], [number, number]]) {
    const map = mapRef.current;
    if (!map) return;
    const width = node.current?.clientWidth || 800;
    map.fitBounds(bounds, {
      padding: width < 600 ? { top: 86, right: 30, bottom: 86, left: 30 } : { top: 90, right: 76, bottom: 90, left: 76 },
      maxZoom: 9, duration: reducedMotion.current ? 0 : 700,
    });
  }

  function focus(region: Region, select: boolean) {
    const map = mapRef.current;
    if (!map || current.current.busy || (select && current.current.canNavigate === false)) return;
    const feature = select && geometryRef.current?.display.features.find(item => String(item.properties.adcode) === region.adcode);
    if (feature) fitBounds(boundsOf({ type: 'FeatureCollection', features: [feature] }));
    else {
      const zoomFloor = region.level === 'province' ? 4.2 : region.level === 'city' ? 7 : 9;
      map.flyTo({ center: region.center, zoom: Math.min(10, Math.max(zoomFloor, map.getZoom() + 2.2)),
        duration: reducedMotion.current ? 0 : 650, essential: true });
    }
    if (select) {
      const targetCode = region.level === 'district' ? region.cityCode || region.adcode : region.adcode;
      cameraTargetCode.current = targetCode === current.current.code ? '' : targetCode;
      current.current.onSelect(region);
    }
  }

  useImperativeHandle(ref, () => ({
    zoom: delta => {
      const map = mapRef.current;
      if (map) map.zoomTo(Math.max(0, Math.min(16, map.getZoom() + Math.log2(Math.max(.1, delta)))), { duration: reducedMotion.current ? 0 : 220 });
    },
    reset: () => {
      const value = geometryRef.current;
      if (value?.code === current.current.code) fitGeometry(value);
    },
    focus: region => focus(region, true),
  }), []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      reducedMotion.current = media.matches;
      setPrefersReducedMotion(media.matches);
      if (!media.matches) spinGlobeRef.current?.();
    };
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN?.trim();
    if (!token || !node.current) {
      setError('Mapbox 底图尚未配置。请在 .env.local 设置 VITE_MAPBOX_ACCESS_TOKEN 并重启服务。');
      return;
    }
    let disposed = false;
    let loaded = false;
    const map = new mapboxgl.Map({
      accessToken: token, container: node.current, style: 'mapbox://styles/mapbox/standard',
      projection: 'globe', language: current.current.language, ...homeCamera, minZoom: 0, maxZoom: 16, attributionControl: true,
      dragRotate: false, pitchWithRotate: false,
    });
    mapRef.current = map;
    let userInteracting = false;
    let spinFrame: number | undefined;
    let rotationPaused = current.current.rotationPaused;
    const secondsPerRevolution = 180;
    const maxSpinZoom = 5;
    const slowSpinZoom = 3;

    function spinGlobe() {
      const zoom = map.getZoom();
      if (disposed || reducedMotion.current || rotationPaused || userInteracting || map.isMoving() || zoom >= maxSpinZoom) return;

      let distancePerSecond = 360 / secondsPerRevolution;
      if (zoom > slowSpinZoom) {
        distancePerSecond *= (maxSpinZoom - zoom) / (maxSpinZoom - slowSpinZoom);
      }
      const center = map.getCenter();
      center.lng -= distancePerSecond;
      map.easeTo({ center, duration: 1000, easing: n => n });
    }

    function scheduleSpin() {
      if (disposed || reducedMotion.current || rotationPaused || userInteracting) return;
      if (spinFrame !== undefined) cancelAnimationFrame(spinFrame);
      spinFrame = requestAnimationFrame(() => {
        spinFrame = undefined;
        spinGlobe();
      });
    }

    function setRotationPaused(paused: boolean) {
      rotationPaused = paused;
      if (paused) {
        if (spinFrame !== undefined) cancelAnimationFrame(spinFrame);
        spinFrame = undefined;
        map.stop();
      } else {
        scheduleSpin();
      }
    }

    const pauseSpin = () => { userInteracting = true; };
    const resumeSpin = () => { userInteracting = false; scheduleSpin(); };
    const onMoveEnd = () => scheduleSpin();
    spinGlobeRef.current = scheduleSpin;
    rotationControlRef.current = setRotationPaused;
    setError('');
    const timeout = window.setTimeout(() => {
      if (!loaded) setError('Mapbox 地图加载超时。请检查网络、Token 权限和域名限制。');
    }, 25000);
    const onLoad = () => {
      if (disposed) return;
      loaded = true; clearTimeout(timeout);
      applyMapboxLanguage(map, current.current.language);
      map.addSource(areaSourceId, { type: 'geojson', data: emptyCollection });
      map.addSource(labelSourceId, { type: 'geojson', data: emptyCollection });
      map.addLayer({ id: fillLayerId, type: 'fill', source: areaSourceId, slot: 'middle',
        paint: { 'fill-color': ['get', 'fillColor'] as ExpressionSpecification, 'fill-opacity': .82, 'fill-outline-color': '#6687a2' } });
      map.addLayer({ id: hoverLayerId, type: 'fill', source: areaSourceId, slot: 'middle', filter: ['==', ['get', 'adcode'], -1],
        paint: { 'fill-color': '#8ecbff', 'fill-opacity': .32, 'fill-outline-color': '#2f79b5' } });
      map.addLayer({ id: labelLayerId, type: 'symbol', source: labelSourceId, slot: 'top', minzoom: 2.5,
        layout: { 'text-field': ['get', 'label'] as ExpressionSpecification, 'text-size': 11, 'text-allow-overlap': false },
        paint: { 'text-color': '#294b68', 'text-halo-color': '#fff', 'text-halo-width': 1.3 } });
      map.on('mousemove', fillLayerId, (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0] as { properties?: Record<string, unknown> } | undefined;
        const code = String(feature?.properties?.adcode ?? '');
        const region = current.current.regions.find(item => item.adcode === code);
        setHighlighted(region && !current.current.busy ? code : current.current.hoveredCode);
        current.current.onHover(region && !current.current.busy ? code : undefined);
        map.getCanvas().style.cursor = region && !current.current.busy ? 'pointer' : '';
      });
      map.on('mouseleave', fillLayerId, () => {
        setHighlighted(current.current.hoveredCode);
        current.current.onHover(undefined);
        map.getCanvas().style.cursor = '';
      });
      map.on('click', fillLayerId, event => {
        const feature = event.features?.[0] as { properties?: Record<string, unknown> } | undefined;
        const code = String(feature?.properties?.adcode ?? '');
        const region = current.current.regions.find(item => item.adcode === code);
        if (region) focus(region, true);
      });
      map.on('mousedown', pauseSpin);
      map.on('mouseup', resumeSpin);
      map.on('touchstart', pauseSpin);
      map.on('touchend', resumeSpin);
      map.on('touchcancel', resumeSpin);
      map.on('dragend', resumeSpin);
      map.on('pitchend', resumeSpin);
      map.on('rotateend', resumeSpin);
      map.on('moveend', onMoveEnd);
      setMapReady(true);
      spinGlobe();
    };
    const onError = (event: mapboxgl.ErrorEvent) => {
      if (!loaded) {
        clearTimeout(timeout);
        setError(event.error?.message?.toLowerCase().includes('token')
          ? 'Mapbox Token 无效或无权访问当前地图样式。'
          : 'Mapbox 地图加载失败。请检查网络、Token 权限和域名限制。');
      }
    };
    map.on('load', onLoad);
    map.on('error', onError);
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(node.current);
    return () => {
      disposed = true; clearTimeout(timeout); resize.disconnect();
      if (spinFrame !== undefined) cancelAnimationFrame(spinFrame);
      spinGlobeRef.current = null;
      rotationControlRef.current = null;
      map.off('mousedown', pauseSpin); map.off('mouseup', resumeSpin);
      map.off('touchstart', pauseSpin); map.off('touchend', resumeSpin); map.off('touchcancel', resumeSpin);
      map.off('dragend', resumeSpin); map.off('pitchend', resumeSpin); map.off('rotateend', resumeSpin);
      map.off('moveend', onMoveEnd); map.stop();
      map.off('load', onLoad); map.off('error', onError); map.remove(); mapRef.current = null;
       setMapReady(false); loadedCode.current = '';
    };
  }, [retry]);

  useEffect(() => {
    if (mapReady) rotationControlRef.current?.(props.rotationPaused);
  }, [mapReady, props.rotationPaused]);

  useEffect(() => {
    if (mapReady && mapRef.current) applyMapboxLightTheme(mapRef.current);
  }, [mapReady]);

  useEffect(() => {
    if (mapReady && mapRef.current) applyMapboxLanguage(mapRef.current, props.language);
  }, [mapReady, props.language]);

  useEffect(() => {
    if (!mapReady) return;
    const controller = new AbortController();
    setError('');
    geometryRef.current = undefined;
    (mapRef.current?.getSource(areaSourceId) as GeoJSONSource | undefined)?.setData(emptyCollection);
    (mapRef.current?.getSource(labelSourceId) as GeoJSONSource | undefined)?.setData(emptyCollection);
    if (cameraTargetCode.current && cameraTargetCode.current !== props.code) cameraTargetCode.current = '';
    async function load() {
      try {
        let source = geometryCache.get(props.code);
        if (!source) {
          const response = await fetch(`/maps/${props.code}.json`, { signal: controller.signal });
          if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('当前地区暂无下一级区划资源，可返回上一级查看。');
          source = await response.json() as MapGeometry; geometryCache.set(props.code, source);
        }
        if (controller.signal.aborted) return;
        const display = props.code === '100000'
          ? props.commercial ? commercialMainland(source) : nationalMainland(source)
          : source;
        setGeometry({ code: props.code, source, display });
      } catch (reason) {
        if (!controller.signal.aborted) setError((reason as Error).message);
      }
    }
    void load();
    return () => controller.abort();
  }, [props.code, props.commercial, mapReady, retry]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !geometry || geometry.code !== props.code) return;
    geometryRef.current = geometry;
    const areaSource = map.getSource(areaSourceId) as GeoJSONSource;
    const labelsSource = map.getSource(labelSourceId) as GeoJSONSource;
    areaSource.setData(buildMapboxAreaData(geometry.display, props.regions, props.metric, props.heatVisible,
      props.weatherVisible, props.warnings, props.allRegions) as unknown as MapboxData);
    labelsSource.setData(labelCollection(geometry.display) as MapboxData);
    if (loadedCode.current !== props.code) {
      loadedCode.current = props.code;
      const cameraAlreadyAtTarget = cameraTargetCode.current === props.code;
      cameraTargetCode.current = '';
      if (!cameraAlreadyAtTarget) fitGeometry(geometry);
    }
    setHighlighted(props.hoveredCode);
  }, [mapReady, geometry, props.code, props.commercial, props.regions, props.allRegions, props.warnings, props.metric, props.heatVisible, props.weatherVisible]);

  useEffect(() => { setHighlighted(props.hoveredCode); }, [props.hoveredCode, mapReady]);

  return <div className="map-container mapbox-container" data-testid="mapbox-map" data-region-code={props.code}>
    <div ref={node} className="mapbox-canvas" role="img" aria-label="Mapbox 全球地球地图，叠加当前地区理赔汇总。" />
    {!mapReady && !error && <div className="map-status" role="status"><span className="spinner" />正在加载 Mapbox 地球…</div>}
    {error && <div className="map-status map-error mapbox-error" role="alert"><strong>Mapbox 地图暂不可用</strong><span>{error}</span><button onClick={() => setRetry(value => value + 1)}>重试</button></div>}
  </div>;
});
