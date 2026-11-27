import { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import mapboxgl, {
  type ExpressionSpecification,
  type GeoJSONSource,
  type Map as MapboxMap,
  type MapLayerMouseEvent,
} from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { ForecastRisk, MapDestination, Metric, OfficialWeatherAlert, Region, RegionStat, Warning } from '../shared/types';
import { shortName } from './api';
import { buildMapboxAreaData } from './mapbox-areas';
import { commercialMainland, nationalMainland, type MapGeometry } from './map-geometry';
import { applyMapboxLightTheme } from './mapbox-theme';
import { applyMapboxLanguage, type MapboxLanguage } from './mapbox-language';
import { mapboxGlobalCamera } from './mapbox-camera';
import type { MapHandle } from './map-handle';

type Props = {
  code: string; regions: RegionStat[]; allRegions: Region[]; warnings: Warning[]; forecastRisks: ForecastRisk[]; officialAlerts: OfficialWeatherAlert[]; metric: Metric;
  heatVisible: boolean; weatherVisible: boolean; forecastReady: boolean;
  canNavigate?: boolean; commercial?: boolean; wholeRegion?: boolean; language: MapboxLanguage;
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
const alertSourceId = 'official-weather-alert-points';
const fillLayerId = 'claim-region-fill';
const hoverLayerId = 'claim-region-hover';
const labelLayerId = 'claim-region-labels';
const geometryCache = new Map<string, MapGeometry>();
const emptyCollection = { type: 'FeatureCollection', features: [] } as MapboxData;
const introCamera = { center: [105, 25] as [number, number], zoom: 0.08, bearing: 0, pitch: 58 };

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

function alertPointCollection(alerts: OfficialWeatherAlert[]) {
  return {
    type: 'FeatureCollection' as const,
    features: alerts.flatMap(alert => alert.points.map(point => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: point.coordinates },
      properties: { color: `rgba(${alert.color.red},${alert.color.green},${alert.color.blue},${alert.color.alpha})`, headline: alert.headline, regionName: point.regionName },
    }))),
  };
}

export const MapboxMapView = memo(forwardRef<MapHandle, Props>(function MapboxMapView(props, ref) {
  const node = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapboxMap | null>(null);
  const spinGlobeRef = useRef<(() => void) | null>(null);
  const rotationControlRef = useRef<((paused: boolean) => void) | null>(null);
  const current = useRef(props); current.current = props;
  const highlightedCode = useRef<string | undefined>(undefined);
  const appliedHighlightCode = useRef<string | undefined | null>(null);
  const mapHoveredCode = useRef<string | undefined>(undefined);
  const geometryRef = useRef<LoadedGeometry | undefined>(undefined);
  const introPlayedRef = useRef(false);
  const loadedCode = useRef('');
  const cameraTargetCode = useRef('');
  const previousCode = useRef(props.code);
  const focusComplete = useRef<(() => void) | undefined>(undefined);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const reducedMotion = useRef(prefersReducedMotion);
  reducedMotion.current = prefersReducedMotion;
  const [mapReady, setMapReady] = useState(false);
  const [cameraPhase, setCameraPhase] = useState<'intro' | 'settled'>('intro');
  const [cameraZoom, setCameraZoom] = useState(introCamera.zoom);
  const [geometry, setGeometry] = useState<LoadedGeometry>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const areaData = useMemo(() => {
    if (!geometry || geometry.code !== props.code) return undefined;
    return buildMapboxAreaData(geometry.display, props.regions, props.metric, props.heatVisible,
      props.weatherVisible, props.warnings, props.allRegions, props.forecastRisks, props.forecastReady) as unknown as MapboxData;
  }, [geometry, props.code, props.regions, props.metric, props.heatVisible, props.weatherVisible,
    props.warnings, props.allRegions, props.forecastRisks, props.forecastReady]);

  function setHighlighted(code?: string) {
    highlightedCode.current = code;
    const map = mapRef.current;
    if (!map || !map.getLayer(hoverLayerId)) {
      appliedHighlightCode.current = null;
      return;
    }
    if (appliedHighlightCode.current === code) return;
    map.setFilter(hoverLayerId, ['==', ['get', 'adcode'], code ? Number(code) : -1]);
    appliedHighlightCode.current = code;
  }

  function cancelFocusSelection() {
    if (focusComplete.current) mapRef.current?.off('moveend', focusComplete.current);
    focusComplete.current = undefined;
  }

  function animateHome(initial = false) {
    cancelFocusSelection();
    const map = mapRef.current;
    if (!map) return;
    map.stop();
    const duration = reducedMotion.current ? 0 : initial ? 1450 : 950;
    map.flyTo({
      ...mapboxGlobalCamera,
      duration,
      curve: initial ? 1.25 : 1.42,
      speed: initial ? 0.65 : 0.8,
      essential: true,
    });
    if (duration === 0) setCameraPhase('settled');
    else map.once('moveend', () => setCameraPhase('settled'));
  }

  function fitGeometry(value: LoadedGeometry) {
    const map = mapRef.current;
    if (!map) return;
    if (value.code === '100000') {
      const playIntro = !introPlayedRef.current;
      introPlayedRef.current = true;
      animateHome(playIntro);
      return;
    }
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
    cancelFocusSelection();
    map.stop();
    const selectAfterMove = select && region.level === 'city' && region.provinceCode === current.current.code;
    if (selectAfterMove) {
      const expectedCode = current.current.code;
      const complete = () => {
        focusComplete.current = undefined;
        if (current.current.code === expectedCode && current.current.canNavigate !== false) current.current.onSelect(region);
      };
      focusComplete.current = complete;
      map.once('moveend', complete);
    }
    const feature = select && geometryRef.current?.display.features.find(item => String(item.properties.adcode) === region.adcode);
    if (feature) fitBounds(boundsOf({ type: 'FeatureCollection', features: [feature] }));
    else {
      const zoomFloor = region.level === 'province' ? 4.2 : region.level === 'city' ? 7 : 9;
      map.flyTo({ center: region.center, zoom: Math.min(10, Math.max(zoomFloor, map.getZoom() + 2.2)),
        duration: reducedMotion.current ? 0 : 650, essential: true });
    }
    if (select && !selectAfterMove) {
      const targetCode = region.level === 'district' ? region.cityCode || region.adcode : region.adcode;
      cameraTargetCode.current = targetCode === current.current.code ? '' : targetCode;
      current.current.onSelect(region);
    }
  }

  function focusDestination(destination: MapDestination) {
    const map = mapRef.current;
    if (!map) return;
    cancelFocusSelection();
    map.stop();
    map.flyTo({ center: destination.center, zoom: 5.2, duration: reducedMotion.current ? 0 : 700, essential: true });
  }

  useImperativeHandle(ref, () => ({
    zoom: delta => {
      cancelFocusSelection();
      const map = mapRef.current;
      if (map) map.zoomTo(Math.max(0, Math.min(16, map.getZoom() + Math.log2(Math.max(.1, delta)))), { duration: reducedMotion.current ? 0 : 220 });
    },
    reset: () => {
      cancelFocusSelection();
      const value = geometryRef.current;
      if (value?.code === current.current.code) fitGeometry(value);
    },
    home: () => {
      cameraTargetCode.current = current.current.code === '100000' ? '' : '100000';
      animateHome();
    },
    highlight: setHighlighted,
    focus: region => focus(region, true),
    focusDestination,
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
      projection: 'globe', language: current.current.language, ...introCamera, minZoom: 0, maxZoom: 16, attributionControl: true,
      dragRotate: false, pitchWithRotate: false,
    });
    mapRef.current = map;
    appliedHighlightCode.current = null;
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
    const onMoveEnd = () => { setCameraZoom(map.getZoom()); scheduleSpin(); };
    spinGlobeRef.current = scheduleSpin;
    rotationControlRef.current = setRotationPaused;
    setError('');
    const timeout = window.setTimeout(() => {
      if (!loaded) setError('Mapbox 地图加载超时。请检查网络、Token 权限和域名限制。');
    }, 25000);
    const onLoad = () => {
      if (disposed) return;
      loaded = true; clearTimeout(timeout);
      setCameraPhase('intro');
      applyMapboxLanguage(map, current.current.language);
      map.addSource(areaSourceId, { type: 'geojson', data: emptyCollection });
      map.addSource(labelSourceId, { type: 'geojson', data: emptyCollection });
      map.addSource(alertSourceId, { type: 'geojson', data: emptyCollection });
      map.addLayer({ id: fillLayerId, type: 'fill', source: areaSourceId, slot: 'middle',
        paint: { 'fill-color': ['get', 'fillColor'] as ExpressionSpecification, 'fill-opacity': .82, 'fill-outline-color': '#6687a2' } });
      map.addLayer({ id: hoverLayerId, type: 'fill', source: areaSourceId, slot: 'middle', filter: ['==', ['get', 'adcode'], -1],
        paint: { 'fill-color': '#8ecbff', 'fill-opacity': .32, 'fill-outline-color': '#2f79b5' } });
      setHighlighted(highlightedCode.current);
      map.addLayer({ id: 'official-weather-alert-markers', type: 'circle', source: alertSourceId, slot: 'top',
        paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'] as ExpressionSpecification, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5, 'circle-opacity': .96 },
        layout: { visibility: current.current.weatherVisible ? 'visible' : 'none' } });
      map.addLayer({ id: labelLayerId, type: 'symbol', source: labelSourceId, slot: 'top', minzoom: 2.5,
        layout: { 'text-field': ['get', 'label'] as ExpressionSpecification, 'text-size': 11, 'text-allow-overlap': false,
          visibility: current.current.language === 'zh-Hans' ? 'visible' : 'none' },
        paint: { 'text-color': '#294b68', 'text-halo-color': '#fff', 'text-halo-width': 1.3 } });
      map.on('mousemove', fillLayerId, (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0] as { properties?: Record<string, unknown> } | undefined;
        const code = String(feature?.properties?.adcode ?? '');
        const region = current.current.regions.find(item => item.adcode === code);
        const hoverCode = region && !current.current.busy ? code : undefined;
        if (mapHoveredCode.current !== hoverCode) {
          mapHoveredCode.current = hoverCode;
          current.current.onHover(hoverCode);
        }
        setHighlighted(hoverCode);
        map.getCanvas().style.cursor = region && !current.current.busy ? 'pointer' : '';
      });
      map.on('mouseleave', fillLayerId, () => {
        mapHoveredCode.current = undefined;
        setHighlighted(undefined);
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
      map.on('dragstart', cancelFocusSelection);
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
      cancelFocusSelection();
      map.off('dragstart', cancelFocusSelection);
      map.off('mousedown', pauseSpin); map.off('mouseup', resumeSpin);
      map.off('touchstart', pauseSpin); map.off('touchend', resumeSpin); map.off('touchcancel', resumeSpin);
      map.off('dragend', resumeSpin); map.off('pitchend', resumeSpin); map.off('rotateend', resumeSpin);
      map.off('moveend', onMoveEnd); map.stop();
      map.off('load', onLoad); map.off('error', onError); map.remove(); mapRef.current = null;
       setMapReady(false); setCameraPhase('intro'); loadedCode.current = ''; introPlayedRef.current = false;
    };
  }, [retry]);

  useEffect(() => {
    if (mapReady) rotationControlRef.current?.(props.rotationPaused);
  }, [mapReady, props.rotationPaused]);

  useEffect(() => {
    if (mapReady && mapRef.current) applyMapboxLightTheme(mapRef.current);
  }, [mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    const previous = previousCode.current;
    previousCode.current = props.code;
    if (previous !== '100000' && props.code === '100000') {
      cameraTargetCode.current = '100000';
      animateHome();
    }
  }, [mapReady, props.code]);

  useEffect(() => {
    if (mapReady && mapRef.current) {
      applyMapboxLanguage(mapRef.current, props.language);
      if (mapRef.current.getLayer(labelLayerId)) {
        mapRef.current.setLayoutProperty(labelLayerId, 'visibility', props.language === 'zh-Hans' ? 'visible' : 'none');
      }
    }
  }, [mapReady, props.language]);

  useEffect(() => {
    if (!mapReady) return;
    cancelFocusSelection();
    const controller = new AbortController();
    setError('');
    geometryRef.current = undefined;
    (mapRef.current?.getSource(areaSourceId) as GeoJSONSource | undefined)?.setData(emptyCollection);
    (mapRef.current?.getSource(labelSourceId) as GeoJSONSource | undefined)?.setData(emptyCollection);
    if (cameraTargetCode.current && cameraTargetCode.current !== props.code) cameraTargetCode.current = '';
    async function load() {
      try {
        const sourceCode = props.wholeRegion ? '100000' : props.code;
        let source = geometryCache.get(sourceCode);
        if (!source) {
          const response = await fetch(`/maps/${sourceCode}.json`, { signal: controller.signal });
          if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('当前地区暂无下一级区划资源，可返回上一级查看。');
          source = await response.json() as MapGeometry; geometryCache.set(sourceCode, source);
        }
        if (controller.signal.aborted) return;
        const display = props.code === '100000'
          ? props.commercial ? commercialMainland(source) : nationalMainland(source)
          : props.wholeRegion ? { ...source, features: source.features.filter(feature => String(feature.properties.adcode) === props.code) } : source;
        setGeometry({ code: props.code, source, display });
      } catch (reason) {
        if (!controller.signal.aborted) setError((reason as Error).message);
      }
    }
    void load();
    return () => controller.abort();
  }, [props.code, props.commercial, props.wholeRegion, mapReady, retry]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !geometry || geometry.code !== props.code || !areaData) return;
    geometryRef.current = geometry;
    const areaSource = map.getSource(areaSourceId) as GeoJSONSource;
    areaSource.setData(areaData);
    if (loadedCode.current !== props.code) {
      loadedCode.current = props.code;
      const cameraAlreadyAtTarget = cameraTargetCode.current === props.code;
      cameraTargetCode.current = '';
      if (!cameraAlreadyAtTarget) fitGeometry(geometry);
    }
  }, [mapReady, geometry, props.code, areaData]);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !geometry || geometry.code !== props.code) return;
    (map.getSource(labelSourceId) as GeoJSONSource).setData(labelCollection(geometry.display) as MapboxData);
  }, [mapReady, geometry, props.code]);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    (mapRef.current.getSource(alertSourceId) as GeoJSONSource).setData(alertPointCollection(props.officialAlerts) as MapboxData);
  }, [mapReady, props.officialAlerts]);

  useEffect(() => {
    const map = mapRef.current;
    if (mapReady && map?.getLayer('official-weather-alert-markers')) {
      map.setLayoutProperty('official-weather-alert-markers', 'visibility', props.weatherVisible ? 'visible' : 'none');
    }
  }, [mapReady, props.weatherVisible]);

  return <div className="map-container mapbox-container" data-testid="mapbox-map" data-region-code={props.code} data-camera-phase={cameraPhase} data-camera-zoom={cameraZoom.toFixed(2)}>
    <div ref={node} className="mapbox-canvas" role="img" aria-label="Mapbox 全球地球地图，叠加当前地区理赔汇总。" />
    {!mapReady && !error && <div className="map-status" role="status"><span className="spinner" />正在加载 Mapbox 地球…</div>}
    {error && <div className="map-status map-error mapbox-error" role="alert"><strong>Mapbox 地图暂不可用</strong><span>{error}</span><button onClick={() => setRetry(value => value + 1)}>重试</button></div>}
  </div>;
}));
