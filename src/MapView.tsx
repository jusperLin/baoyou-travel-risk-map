import { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import * as echarts from 'echarts/core';
import { ScatterChart } from 'echarts/charts';
import { GeoComponent } from 'echarts/components';
import { LabelLayout } from 'echarts/features';
import { SVGRenderer } from 'echarts/renderers';
import type { Metric, Region, RegionStat, Warning } from '../shared/types';
import { shortName } from './api';
import type { Point, WeatherSelection } from './weather-layout';
import { weatherAreaColor } from './weather-fill';
import { ClaimsHeatOverlay } from './ClaimsHeatOverlay';
import { buildClaimsHeatPoints, heatAreaColor, heatBreaks, type HeatPoint } from './claims-heat';
import { commercialMainland, nationalMainland, type MapGeometry } from './map-geometry';
import { SouthSeaInset } from './SouthSeaInset';

echarts.use([ScatterChart, GeoComponent, LabelLayout, SVGRenderer]);
const colors = ['#d3eaff', '#9fceff', '#62afff', '#2488f4', '#0060eb'];
type Geometry = Parameters<typeof echarts.registerMap>[1];
type GeoJSON = { features: { properties: { name: string; centroid?: Point }; geometry: { coordinates: unknown } }[] };
const mapCache = new Map<string, Geometry>();
let nationalSource: MapGeometry | undefined;
const depthLayers = [0, 12, 8, 4];
export function cutoffs(regions: RegionStat[], metric: Metric) {
  const values = regions.map(r => metric === 'amount' ? (r.paidFen ?? 0) : (r.count ?? 0)).filter(v => v > 0).sort((a, b) => a - b);
  return [0.2, 0.4, 0.6, 0.8].map(q => values[Math.min(values.length - 1, Math.floor(values.length * q))] || 0);
}
export function colorFor(value: number, breaks: number[]) { return value === 0 ? '#171b22' : colors[breaks.filter(b => value > b).length]; }
function bounds(geometry: Geometry) {
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  function walk(value: unknown) {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === 'number' && typeof value[1] === 'number') {
      left = Math.min(left, value[0]); right = Math.max(right, value[0]); bottom = Math.min(bottom, value[1]); top = Math.max(top, value[1]);
    } else value.forEach(walk);
  }
  (geometry as GeoJSON).features.forEach(f => walk(f.geometry.coordinates));
  return { aspect: (right - left) / (top - bottom), center: [(left + right) / 2, (top + bottom) / 2] as Point };
}
function fitSize(width: number, height: number, aspect: number) {
  // The mobile legend has its own space below the map; the national inset
  // retains the southern islands without shrinking the main view.
  const availableWidth = Math.max(1, width - (width > 600 ? 100 : 28)), availableHeight = Math.max(1, height - (width > 600 ? 84 : 170));
  const fitWidth = Math.min(availableWidth, availableHeight * aspect);
  return Math.max(fitWidth, fitWidth / aspect);
}
function layout(width: number, height: number, geometry: Geometry, offset: number) {
  return { layoutCenter: [width / 2, width > 600 ? height / 2 - 16 + offset : (height - 145) / 2 + offset],
    layoutSize: fitSize(width, height, bounds(geometry).aspect * .88) };
}
export type MapHandle = { zoom: (delta: number) => void; reset: () => void; focus: (region: Region) => void };
type Props = {
  code: string; regions: RegionStat[]; metric: Metric; warnings: Warning[]; allRegions: Region[];
  heatVisible: boolean; weatherVisible: boolean; hoveredCode?: string;
  canNavigate?: boolean; commercial?: boolean;
  onSelect: (region: Region) => void; onHover: (code?: string) => void;
  onWeatherSelect: (selection: WeatherSelection) => void; busy: boolean;
};
type Viewport = { heat: HeatPoint[] };

export const MapView = forwardRef<MapHandle, Props>(function MapView(props, ref) {
  const node = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.EChartsType>(null);
  const current = useRef(props); current.current = props;
  const cameraFrame = useRef(0), projectionFrame = useRef(0);
  const cameraAnimating = useRef(false);
  const renderedCode = useRef('');
  const publishViewport = useRef<() => void>(() => {});
  const hovered = useRef<string | undefined>(undefined);
  const highlightedName = useRef<string | undefined>(undefined);
  const [ready, setReady] = useState('');
  const renderedMap = useRef(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [viewport, setViewport] = useState<Viewport>({ heat: [] });
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const reduced = useRef(reducedMotion); reduced.current = reducedMotion;

  function geoState() {
    const geo = (chart.current?.getOption() as { geo?: { zoom: number; center?: Point }[] } | undefined)?.geo?.[0];
    return geo;
  }
  function syncHover() {
    const instance = chart.current;
    if (!instance) return;
    if (highlightedName.current) instance.dispatchAction({ type: 'downplay', geoIndex: 0, name: highlightedName.current });
    const region = current.current.regions.find(region => region.adcode === current.current.hoveredCode);
    highlightedName.current = region?.name;
    if (region) instance.dispatchAction({ type: 'highlight', geoIndex: 0, name: region.name });
  }
  function setCamera(center: Point, zoom: number) {
    chart.current?.setOption({ geo: depthLayers.map((_, index) => ({ id: `map-layer-${index}`, center, zoom })) });
    syncHover();
  }
  function animateCamera(center: Point, zoom: number, done?: () => void) {
    cancelAnimationFrame(cameraFrame.current);
    cameraAnimating.current = true;
    const instance = chart.current;
    const geo = geoState();
    if (!instance || !geo) { cameraAnimating.current = false; done?.(); return; }
    const startCenter = geo.center || instance.convertFromPixel({ geoIndex: 0 }, [instance.getWidth() / 2, instance.getHeight() / 2]) as Point;
    const startZoom = geo.zoom || 1;
    const start = performance.now();
    const expectedCode = current.current.code;
    function tick(now: number) {
      if (!chart.current || current.current.code !== expectedCode) return;
      const progress = reduced.current ? 1 : Math.min(1, (now - start) / 680);
      // Smoothstep gives the camera a soft launch and landing with its fastest
      // movement in the middle of the push-in.
      const ease = progress < .5 ? 4 * progress ** 3 : 1 - Math.pow(-2 * progress + 2, 3) / 2;
      setCamera([startCenter[0] + (center[0] - startCenter[0]) * ease, startCenter[1] + (center[1] - startCenter[1]) * ease], startZoom + (zoom - startZoom) * ease);
      if (progress < 1) cameraFrame.current = requestAnimationFrame(tick);
      else { cameraAnimating.current = false; done?.(); }
    }
    cameraFrame.current = requestAnimationFrame(tick);
  }
  function focus(region: Region) {
    if (current.current.busy) return;
    const geometry = mapCache.get(current.current.code) as GeoJSON | undefined;
    const center = geometry?.features.find(f => f.properties.name === region.name)?.properties.centroid || region.center;
    animateCamera(center, Math.min(5, (geoState()?.zoom || 1) * 1.65), () => current.current.onSelect(region));
  }
  useImperativeHandle(ref, () => ({
    zoom: delta => {
      const instance = chart.current;
      if (!instance || !geoState()) return;
      const center = geoState()?.center || instance.convertFromPixel({ geoIndex: 0 }, [instance.getWidth() / 2, instance.getHeight() / 2]) as Point;
      animateCamera(center, Math.max(.7, Math.min(6, (geoState()?.zoom || 1) * delta)));
    },
    reset: () => { const geometry = mapCache.get(current.current.code); if (geometry) animateCamera(bounds(geometry).center, 1); },
    focus,
  }));

  publishViewport.current = () => {
    const instance = chart.current, p = current.current;
    if (!instance || !geoState() || ready !== p.code) return;
    const width = instance.getWidth(), height = instance.getHeight();
    const project = (coord: Point) => instance.convertToPixel({ geoIndex: 0 }, coord) as Point | undefined;
    const heat = buildClaimsHeatPoints(p.regions, p.metric, project, width, height);
    setViewport({ heat });
  };
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => setReducedMotion(media.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  useEffect(() => {
    const instance = echarts.init(node.current!, undefined, { renderer: 'svg' });
    chart.current = instance;
    const scheduleProjection = () => {
      cancelAnimationFrame(projectionFrame.current);
      projectionFrame.current = requestAnimationFrame(() => publishViewport.current());
    };
    const observer = new ResizeObserver(() => {
      instance.resize();
      const geometry = mapCache.get(current.current.code);
      if (geometry && geoState()) instance.setOption({ geo: depthLayers.map((offset, index) => ({ id: `map-layer-${index}`,
        ...layout(instance.getWidth(), instance.getHeight(), geometry, offset) })),
        series: [{ id: 'region-labels', label: { fontSize: instance.getWidth() > 600 ? 14 : 10 } }] });
      syncHover();
      scheduleProjection();
    });
    observer.observe(node.current!);
    instance.on('rendered', scheduleProjection);
    instance.on('georoam', () => {
      if (!cameraAnimating.current) {
        cancelAnimationFrame(cameraFrame.current);
        const camera = geoState();
        if (camera?.center) setCamera(camera.center, camera.zoom);
      }
      scheduleProjection();
    });
    const clearHover = () => { if (hovered.current) current.current.onHover(undefined); hovered.current = undefined; };
    const onHover = (event: unknown) => {
      const e = event as { name: string };
      const region = current.current.regions.find(r => r.name === e.name);
      if (!region || current.current.busy) { clearHover(); return; }
      if (hovered.current !== region.adcode) { hovered.current = region.adcode; current.current.onHover(region.adcode); }
    };
    instance.on('mouseover', onHover); instance.on('mousemove', onHover);
    instance.on('mouseout', clearHover); instance.on('globalout', clearHover);
    instance.on('click', (event: unknown) => {
      const region = current.current.regions.find(r => r.name === (event as { name: string }).name);
      if (region && current.current.canNavigate !== false) focus(region);
    });
    return () => { cancelAnimationFrame(cameraFrame.current); cancelAnimationFrame(projectionFrame.current); observer.disconnect(); instance.dispose(); chart.current = null; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setReady(''); cancelAnimationFrame(cameraFrame.current); cameraAnimating.current = false;
    async function load() {
      try {
        let geometry = mapCache.get(props.code);
        if (!geometry) {
          const response = await fetch(`/maps/${props.code}.json`, { signal: controller.signal });
          if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('当前地区暂无下一级区划资源，可返回上一级查看。');
          const source = await response.json();
          if (props.code === '100000') nationalSource = source as MapGeometry;
          geometry = (props.code === '100000'
            ? props.commercial ? commercialMainland(source as MapGeometry) : nationalMainland(source as MapGeometry)
            : source) as Geometry;
          mapCache.set(props.code, geometry);
        }
        if (controller.signal.aborted) return;
        echarts.registerMap(props.code, geometry);
      setReady(props.code); renderedMap.current = true;
      } catch (error) { if (!controller.signal.aborted) setError((error as Error).message); }
    }
    void load(); return () => controller.abort();
  }, [props.code, retry]);

  useEffect(() => {
    if (ready !== props.code || !chart.current) return;
    const p = props, instance = chart.current;
    const geometry = mapCache.get(p.code)!;
    instance.setOption({
      animation: false,
      geo: depthLayers.map((offset, index) => ({ id: `map-layer-${index}`, map: p.code, roam: index === 0, silent: index !== 0,
        z: index === 0 ? 5 : index, scaleLimit: { min: .7, max: 6 }, aspectScale: .88,
        ...layout(instance.getWidth(), instance.getHeight(), geometry, offset),
        itemStyle: index === 0 ? { areaColor: '#171b22', borderColor: '#687789', borderWidth: 1.25 } : {
          areaColor: ['#171b22', '#1d242c', '#252d37', '#2d3742'][index], borderColor: '#455362', borderWidth: .35,
          shadowColor: index === 1 ? '#1d70b75c' : 'transparent', shadowBlur: index === 1 ? 16 : 0, shadowOffsetY: index === 1 ? 9 : 0,
        }, label: { show: false },
        emphasis: { disabled: index !== 0, label: { show: false }, itemStyle: { areaColor: '#242d38', borderColor: '#8ecbff', borderWidth: 2.5 }, z: 10 },
      })),
      series: [{ id: 'region-labels', type: 'scatter', coordinateSystem: 'geo', geoIndex: 0, symbolSize: 1, z: 6, animation: false,
        itemStyle: { opacity: 0 }, label: { show: true, position: 'inside', opacity: 1, fontFamily: 'Microsoft YaHei, sans-serif', fontSize: instance.getWidth() > 600 ? 14 : 10, formatter: (event: { name: string }) => shortName(event.name) }, labelLayout: { hideOverlap: false, moveOverlap: 'shiftY' },
        data: p.regions.map(r => ({
          name: r.name, value: [...((geometry as GeoJSON).features.find(f => f.properties.name === r.name)?.properties.centroid || r.center), 1],
          label: { color: '#c4ceda' },
        })),
      }],
    }, { replaceMerge: ['series'] });
    if (renderedCode.current && renderedCode.current !== p.code) {
      animateCamera(bounds(geometry).center, 1);
    }
    renderedCode.current = p.code;
    publishViewport.current();
  }, [ready, props.code, props.regions, props.metric]);
  useEffect(() => {
    if (ready !== props.code || !chart.current) return;
    const breaks = heatBreaks(props.regions, props.metric);
    chart.current.setOption({ geo: [{ id: 'map-layer-0', regions: props.regions.map(region => {
      const weatherVisible = !__COMMERCIAL_BUILD__ && props.weatherVisible;
      const areaColor = weatherVisible ? weatherAreaColor(region, props.warnings)
        : props.heatVisible ? heatAreaColor(props.metric === 'amount' ? (region.paidFen ?? 0) : (region.count ?? 0), breaks) : '#171b22';
      return { name: region.name, itemStyle: {
        areaColor,
        borderColor: '#687789', borderWidth: 1.25,
      }, emphasis: { itemStyle: { areaColor } } };
    }) }] });
    syncHover();
  }, [ready, props.code, props.regions, props.metric, props.heatVisible, props.weatherVisible, props.warnings]);
  useEffect(() => {
    if (ready !== props.code) return;
    // Emphasis raises the complete outline above shared borders without rebuilding the map on hover.
    syncHover();
  }, [ready, props.code, props.hoveredCode]);
  return <div className="map-container">
    <div ref={node} className="map-canvas" role="img" aria-label={__COMMERCIAL_BUILD__ ? '中国大陆旅行理赔历史分布地图，仅展示全国省级汇总。' : props.commercial ? '中国大陆旅行理赔历史分布地图，仅展示全国省级汇总。' : props.weatherVisible ? '未来七天天气风险底色地图，按区域内最高等级汇总，不代表全域受影响。可使用右侧地区列表下钻，天气卡片查看详情。' : '行政区划理赔热力地图。可使用右侧地区列表通过键盘下钻。'} />
    <ClaimsHeatOverlay points={viewport.heat} visible={false} />
    {props.canNavigate !== false && props.code === '100000' && ready === props.code && nationalSource && <SouthSeaInset geometry={nationalSource} onSelect={() => {
      const hainan = props.regions.find(region => region.adcode === '460000');
      if (hainan) focus(hainan);
    }} />}
    {ready !== props.code && !renderedMap.current && !error && <div className="map-status" role="status"><span className="spinner" />正在加载地图与数据…</div>}
    {error && <div className="map-status map-error" role="alert">{error}<button onClick={() => setRetry(v => v + 1)}>重试</button></div>}
  </div>;
});
