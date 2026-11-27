import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowDown, ArrowRight, Banknote, Bell, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CloudSun, FileText, FileWarning, Globe2, Languages, Layers, LocateFixed, Lock, MapPin, Maximize, Megaphone, Minus, Plus, RefreshCw, Search, ShieldCheck, ShieldX, SlidersHorizontal, Sparkles, Unlock, X } from 'lucide-react';
import { GlassButton, GlassContent, GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuTrigger, GlassScene, GlassSurface } from '@glass-sdk/liquid-glass';
import { Switch } from '@base-ui/react/switch';
import { CLAIM_TYPES, type Claim, type CommercialClaim, type CommercialClaimPage, type ConsularSafetyFeed, type ConsularTopicCategory, type ForecastRisk, type MapDestination, type Metric, type NationalWeather, type NationalWeatherAlertsPart, type NationalWeatherForecastPart, type OfficialWeatherAlert, type Region, type RegionStat, type Registry, type Weather, type Warning } from '../shared/types';
import { dateOffset, money, queryString, request, useApi, type Meta, type Summary } from './api';
import type { MapHandle } from './map-handle';
import { WeatherIcon } from './WeatherIcon';
import StretchPillToggle from './StretchPillToggle';
import { mapboxHeatAreaColors } from './mapbox-areas';
import type { MapboxLanguage } from './mapbox-language';
import './pilot-preview.css';

const MapboxMapView = lazy(() => import('./MapboxMapView').then(module => ({ default: module.MapboxMapView })));
const mapboxTokenConfigured = Boolean(import.meta.env.VITE_MAPBOX_ACCESS_TOKEN?.trim());

const number = (value?: number | null) => value == null ? '—' : value.toLocaleString('zh-CN');
const dateBasisLabel = (basis?: 'reported' | 'closed' | 'occurred') => basis === 'closed' ? '结案日期' : basis === 'occurred' ? '出险日期' : '报案日期';
const timestamp = (value?: string) => value ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '—';
const fullTimestamp = (value?: string | null) => value ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '尚未同步';
const claimDateOnly = (value: string) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
const claimDateLabel = (dataset?: Meta['dataset'] | Meta['dataInfo']) => dataset?.dateBasis === 'closed' || dataset?.dateBasis === 'occurred' ? '出险日期' : dataset ? '报案日期' : '出险日期';
const claimDate = (claim: Pick<Claim | CommercialClaim, 'occurredOn' | 'reportedOn'>, dataset?: Meta['dataset'] | Meta['dataInfo']) => dataset?.dateBasis === 'closed' || dataset?.dateBasis === 'occurred' ? claim.occurredOn ? claimDateOnly(claim.occurredOn) : '接口未提供' : dataset ? claim.reportedOn || '接口未提供' : claim.occurredOn ? claimDateOnly(claim.occurredOn) : '—';
const consularNoticePageSize = 5;
const officialAlertDescriptionLimit = 120;
const EMPTY_FORECAST_RISKS: ForecastRisk[] = [];
const EMPTY_OFFICIAL_ALERTS: OfficialWeatherAlert[] = [];
const EMPTY_REGION_STATS: RegionStat[] = [];
const EMPTY_WARNINGS: Warning[] = [];
const NATIONAL_REGION: Region = { adcode: '100000', name: '全国', provinceCode: '100000', parentCode: '', level: 'province', center: [105, 35] };
type GlobalDestination = MapDestination & { id: string; placeName: string; type: string };
type RankingItemProps = {
  region: RegionStat;
  index: number;
  disabled: boolean;
  active: boolean;
  displayedValue: string;
  countLabel: string;
  barValue: number;
  topValue: number;
  onRegister: (adcode: string, node: HTMLButtonElement | null) => void;
  onHighlight: (adcode?: string) => void;
  onSelect: (region: RegionStat) => void;
};
const RankingItem = memo(function RankingItem({ region, index, disabled, active, displayedValue, countLabel, barValue, topValue, onRegister, onHighlight, onSelect }: RankingItemProps) {
  return <button
    ref={node => onRegister(region.adcode, node)}
    disabled={disabled}
    className={`ranking-item ${active ? 'is-active' : ''}`}
    data-region-code={region.adcode}
    onMouseEnter={() => onHighlight(region.adcode)}
    onMouseLeave={() => onHighlight(undefined)}
    onFocus={() => onHighlight(region.adcode)}
    onBlur={() => onHighlight(undefined)}
    onClick={() => onSelect(region)}
    aria-label={`查看${region.name}`}
  >
    <span className={`rank-number ${index < 3 ? 'top' : ''}`}>{String(index + 1).padStart(2, '0')}</span>
    <div className="rank-main">
      <div><strong>{region.name}</strong><b>{displayedValue}</b></div>
      <div className="rank-sub"><span>{countLabel}</span>{!disabled && <ChevronRight size={13} />}</div>
      <div className="rank-track"><i style={{ width: `${Math.max(0, barValue / topValue * 100)}%` }} /></div>
    </div>
  </button>;
});
type NoticeTab = 'international' | 'project';
const consularTopicLabels: Record<ConsularTopicCategory, string> = {
  destination_risk: '目的地风险', weather: '天气', natural_disaster: '自然灾害', health: '公共卫生',
  local_rules: '当地法律与出入境', personal_security: '人身与治安', other_risk: '其他安全风险',
  filtered_fraud: '诈骗', filtered_routine_travel: '常规出行', filtered_event_or_general: '一般领事提醒',
};
const officialSeverityLabels: Record<OfficialWeatherAlert['severity'], string> = {
  unknown: '未知等级', minor: '影响较低', moderate: '中等影响', severe: '严重影响', extreme: '极端影响',
};
const officialColorLabels: Record<string, string> = {
  red: '红色', orange: '橙色', yellow: '黄色', blue: '蓝色', green: '绿色', purple: '紫色',
};
const officialSeverityLabel = (severity: OfficialWeatherAlert['severity'], colorCode: string) =>
  severity === 'unknown' ? officialColorLabels[colorCode.toLowerCase()] || officialSeverityLabels.unknown : officialSeverityLabels[severity];
const officialAlertIconKind = (alert: OfficialWeatherAlert) => {
  const text = `${alert.eventName} ${alert.headline} ${alert.description}`;
  if (/(空气污染|雾霾|霾|大雾|能见度)/.test(text)) return 'fog';
  if (/(暴雨|大雨|强降雨|降雨|雨)/.test(text)) return 'rain';
  if (/(雷电|雷暴|强对流|冰雹)/.test(text)) return 'storm';
  if (/(暴雪|大雪|降雪|冰冻|寒潮|雪)/.test(text)) return 'snow';
  if (/(台风|飓风)/.test(text)) return 'typhoon';
  if (/(大风|风)/.test(text)) return 'wind';
  if (/(高温|炎热)/.test(text)) return 'sun';
  return 'cloud';
};

function ForecastLocationPicker({ regions, value, onChange, compact = false }: { regions: Region[]; value: string; onChange: (value: string) => void; compact?: boolean }) {
  const selected = regions.find(region => region.adcode === value);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState(selected?.name || '');
  const matches = useMemo(() => {
    const term = query.trim();
    if (!term) return regions.slice(0, 8);
    return regions.filter(region => region.name.includes(term)).slice(0, 8);
  }, [query, regions]);
  useEffect(() => {
    if (!editing) setQuery(selected?.name || '');
  }, [editing, selected?.name]);
  function choose(region?: Region) {
    if (!region) return;
    onChange(region.adcode);
    setQuery(region.name);
    setEditing(false);
  }
  if (editing) return <div className={`forecast-location forecast-location-picker${compact ? ' is-compact' : ''}`} title="输入城市名称后选择目的地"><MapPin size={compact ? 14 : 15} /><div className="forecast-location-combobox"><input autoFocus aria-label="输入预报地区" placeholder="输入城市名称" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') choose(matches[0]); if (event.key === 'Escape') setEditing(false); }} onBlur={() => window.setTimeout(() => setEditing(false), 120)} /><div className="forecast-location-results">{matches.length ? matches.map(region => <button key={region.adcode} type="button" onMouseDown={event => event.preventDefault()} onClick={() => choose(region)}>{region.name}<small>{region.level === 'district' ? '区县' : region.level === 'city' ? '城市' : '省级'}</small></button>) : <p>未找到匹配地区</p>}</div></div></div>;
  return <label className={`forecast-location${compact ? ' is-compact' : ''}`} title="双击选择框可输入城市名称"><MapPin size={compact ? 14 : 15} /><select aria-label="预报地区" value={value} onChange={event => onChange(event.target.value)} onDoubleClick={() => { setQuery(selected?.name || ''); setEditing(true); }}>{regions.map(region => <option key={region.adcode} value={region.adcode}>{region.name}</option>)}</select></label>;
}

function SummaryCards({ summary, commercial = false, pilot = false, amountMetric = true, amountUnit = '元', amountLabel = '理赔金额', glass = false, city, claimsDetails = false, onClaimDetails }: { summary?: Summary; commercial?: boolean; pilot?: boolean; amountMetric?: boolean; amountUnit?: string; amountLabel?: string; glass?: boolean; city?: Region; claimsDetails?: boolean; onClaimDetails?: () => void }) {
  const showAmounts = amountMetric && summary?.disclosure?.amounts !== 'withheld';
  const countValue = summary?.disclosure?.totalCountSuppressed || summary?.totalCount == null
    ? summary ? '受限' : '—' : number(summary.totalCount);
  const cards = commercial
    ? [
      { label: '报案总量', value: countValue, unit: summary?.disclosure?.totalCountSuppressed ? '' : '件', icon: FileWarning, tone: 'claims' },
      ...(showAmounts ? [{ label: amountLabel, value: summary?.totalPaidFen == null ? '—' : money(summary.totalPaidFen), unit: amountUnit, icon: Banknote, tone: 'paid' }] : []),
    ]
    : pilot
    ? [
      { label: '报案件数', value: summary ? number(summary.totalCount ?? 0) : '—', unit: '件', icon: FileWarning, tone: 'claims' },
      { label: amountLabel, value: summary ? money(summary.totalPaidFen ?? 0) : '—', unit: amountUnit, icon: Banknote, tone: 'paid' },
    ]
    : [
      { label: '报案总量', value: summary ? number(summary.totalCount ?? 0) : '—', unit: '件', icon: FileWarning, tone: 'claims' },
      { label: '赔付金额', value: summary ? money(summary.totalPaidFen ?? 0) : '—', unit: '元', icon: Banknote, tone: 'paid' },
      { label: '拒赔案件', value: summary ? number(summary.totalDeniedCount) : '—', unit: '件', icon: ShieldX, tone: 'denied' },
      { label: '事故概率', value: summary?.accidentRate == null ? '待接入' : summary.accidentRate.toFixed(1), unit: summary?.accidentRate == null ? '分母' : '‰', icon: Activity, tone: 'rate' },
    ] as const;
  const Card = glass ? GlassSurface : 'div';
  return <div className="summary-cards" aria-label="当前范围数据摘要">{cards.map(card => <Card className={`summary-card summary-card-${card.tone}`} key={card.label} {...(glass ? { material: 'clear' as const, radius: 11, refraction: 8, interactive: false } : {})}>{card.tone === 'claims' ? <img src="/icons/insurance-case.svg" alt="" aria-hidden="true" /> : card.tone === 'paid' ? <img src="/icons/claim-payment.svg" alt="" aria-hidden="true" /> : <card.icon size={17} aria-hidden="true" />}<div>{card.tone === 'claims' && claimsDetails && city?.level === 'province' && onClaimDetails ? <div className="summary-card-detail-heading"><span>{card.label}</span><button className="summary-card-detail-button" aria-label={`查看${city.name}报案明细`} title={`查看${city.name}报案明细`} onClick={onClaimDetails}><FileText size={12} /></button></div> : <span>{card.label}</span>}<strong>{card.value}<small>{card.unit}</small></strong></div></Card>)}</div>;
}

function Failure({ message, retry }: { message: string; retry: () => void }) {
  return <div className="failure" role="alert"><p>{message}</p><button className="text-button" onClick={retry}><RefreshCw size={14} />重新加载</button></div>;
}

function Breadcrumbs({ province, city, onNational, onProvince }: { province?: Region; city?: Region; onNational: () => void; onProvince: () => void }) {
  const activeKey = city ? 'city' : province ? 'province' : 'national';
  const pill = useRef<HTMLSpanElement>(null);
  const tabs = useRef(new Map<string, HTMLElement>());
  const mounted = useRef(false);

  useEffect(() => {
    const moveToActive = (animate: boolean) => {
      const target = tabs.current.get(activeKey);
      const indicator = pill.current;
      if (!target || !indicator) return;
      const previous = indicator.style.transition;
      if (!animate) indicator.style.transition = 'none';
      indicator.style.transform = `translateX(${target.offsetLeft}px)`;
      indicator.style.width = `${target.offsetWidth}px`;
      if (!animate) {
        void indicator.offsetWidth;
        indicator.style.transition = previous;
      }
    };
    const frame = requestAnimationFrame(() => {
      moveToActive(mounted.current);
      mounted.current = true;
    });
    const handleResize = () => moveToActive(false);
    window.addEventListener('resize', handleResize);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', handleResize); };
  }, [activeKey, province?.adcode, city?.adcode]);

  return <nav className="breadcrumbs t-tabs" aria-label="地图层级">
    <span ref={pill} className="t-tabs-pill" aria-hidden="true" />
    <button ref={element => { if (element) tabs.current.set('national', element); else tabs.current.delete('national'); }} className="t-tab" role="tab" aria-selected={activeKey === 'national'} onClick={onNational}><Globe2 size={14} />全国</button>
    {province && <><ChevronRight className="t-tabs-separator" size={13} /><button ref={element => { if (element) tabs.current.set('province', element); else tabs.current.delete('province'); }} className="t-tab" role="tab" aria-selected={activeKey === 'province'} onClick={onProvince}>{province.name}</button></>}
    {city && <><ChevronRight className="t-tabs-separator" size={13} /><span ref={element => { if (element) tabs.current.set('city', element); else tabs.current.delete('city'); }} className="t-tab" role="tab" aria-selected={activeKey === 'city'} aria-current="page">{city.name}</span></>}
  </nav>;
}

export default function App() {
  const meta = useApi<Meta>('meta');
  const [fallbackMeta, setFallbackMeta] = useState<Meta>();
  const metadataRetryable = meta.failureStatus === 0 || (meta.failureStatus !== undefined && meta.failureStatus >= 500);
  useEffect(() => {
    if (!meta.error || meta.data || !metadataRetryable) return;
    const controller = new AbortController();
    fetch('/maps/regions.json', { signal: controller.signal, cache: 'force-cache' }).then(async response => {
      if (!response.ok) throw new Error('Static region registry unavailable.');
      const registry = await response.json() as Registry;
      if (!Array.isArray(registry.provinces) || !Array.isArray(registry.cities) || !Array.isArray(registry.districts)) {
        throw new Error('Static region registry is invalid.');
      }
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(new Date());
      if (!controller.signal.aborted) setFallbackMeta({
        ...registry, claimTypes: [...CLAIM_TYPES], today, latestDate: dateOffset(today, -1),
        mode: __COMMERCIAL_BUILD__ ? 'commercial' : 'demo',
        features: { claimsDetails: false, weather: false, amountMetric: false },
      });
    }).catch(() => {});
    return () => controller.abort();
  }, [meta.data, meta.error, metadataRetryable]);
  const degraded = !meta.data && !!fallbackMeta && metadataRetryable;
  return <>
    {meta.data ? <Workspace meta={meta.data} /> : degraded ? <Workspace meta={fallbackMeta!} degraded onRetryMeta={meta.retry} /> : meta.error ? <main><Failure message={meta.error} retry={meta.retry} /></main> : <div className="initial-loading" role="status"><span className="spinner" />正在准备全国行政区划…</div>}
  </>;
}

function Workspace({ meta, degraded = false, onRetryMeta }: { meta: Meta; degraded?: boolean; onRetryMeta?: () => void }) {
  const [province, setProvince] = useState<Region>();
  const [city, setCity] = useState<Region>();
  const [district, setDistrict] = useState<Region>();
  const commercial = __COMMERCIAL_BUILD__ || meta.mode === 'commercial';
  const publicTestData = !__COMMERCIAL_BUILD__ && meta.publicTestData === true;
  const features = {
    claimsDetails: meta.features?.claimsDetails ?? !commercial,
    weather: meta.features?.weather ?? !commercial,
    amountMetric: meta.features?.amountMetric ?? !commercial,
  };
  const weatherEnabled = features.weather;
  const [metric, setMetric] = useState<Metric>(commercial && !features.amountMetric ? 'count' : 'amount');
  const [type, setType] = useState('all');
  const pilot = !!meta.dataset;
  const amountLabel = pilot || commercial ? '理赔金额' : '赔付金额';
  const amountUnit = pilot || publicTestData ? `${(meta.dataset?.amountCurrency || meta.dataInfo?.amountCurrency) === 'CNY' ? '人民币' : meta.dataset?.amountCurrency || meta.dataInfo?.amountCurrency || ''}${meta.dataset?.amountUnit || meta.dataInfo?.amountUnit || '元'}`.trim() : commercial && features.amountMetric
    ? `${meta.dataInfo?.amountCurrency || ''} ${meta.dataInfo?.amountUnit || ''}`.trim() : '元';
  const earliestDate = meta.dataset?.earliestDate || meta.dataInfo?.earliestDate;
  const hasAllPeriod = pilot || publicTestData || commercial;
  const [period, setPeriod] = useState(hasAllPeriod ? 'all' : '30');
  const [start, setStart] = useState(hasAllPeriod ? earliestDate || dateOffset(meta.latestDate, -29) : dateOffset(meta.latestDate, -29));
  const [end, setEnd] = useState(meta.latestDate);
  const [weatherVisible, setWeatherVisible] = useState(false);
  const [heatVisible, setHeatVisible] = useState(true);
  const [weatherDrawerOpen, setWeatherDrawerOpen] = useState(false);
  const [claimsDrawerOpen, setClaimsDrawerOpen] = useState(false);
  const [noticeDrawerOpen, setNoticeDrawerOpen] = useState(false);
  const [noticeTab, setNoticeTab] = useState<'international' | 'project'>('international');
  const [noticePage, setNoticePage] = useState(0);
  const [noticeCategory, setNoticeCategory] = useState<ConsularTopicCategory | 'all'>('all');
  const noticeList = useRef<HTMLDivElement>(null);
  const [claimsRegion, setClaimsRegion] = useState<Region>();
  const [search, setSearch] = useState('');
  const [topbarSearchOpen, setTopbarSearchOpen] = useState(false);
  const [globalResults, setGlobalResults] = useState<GlobalDestination[]>([]);
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [pendingDestination, setPendingDestination] = useState<GlobalDestination>();
  const [rotationPaused, setRotationPaused] = useState(true);
  const [mapLanguage, setMapLanguage] = useState<MapboxLanguage>('en');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [listSearch, setListSearch] = useState('');
  const [forecastCity, setForecastCity] = useState('330100');
  const [hoveredCode, setHoveredCode] = useState<string>();
  const rankingList = useRef<HTMLDivElement>(null);
  const rankingItems = useRef(new Map<string, HTMLButtonElement>());
  const hoveredCodeRef = useRef(hoveredCode);
  hoveredCodeRef.current = hoveredCode;
  const map = useRef<MapHandle>(null);
  const mapPanel = useRef<HTMLElement>(null);
  const validDates = !!start && !!end && start <= end;
  const parameters = { start, end, type, province: province?.adcode, city: city?.adcode, district: district?.adcode, metric };
  const summary = useApi<Summary>(!degraded && validDates ? `risk/summary?${queryString(parameters)}` : null);
  const nationalWeatherEnabled = weatherEnabled && (weatherDrawerOpen || weatherVisible);
  const nationalForecast = useApi<NationalWeatherForecastPart>(nationalWeatherEnabled ? 'weather/national/forecast' : null);
  const nationalAlerts = useApi<NationalWeatherAlertsPart>(nationalWeatherEnabled ? 'weather/national/alerts?excludeSeverity=minor' : null);
  const nationalWeather = useMemo(() => ({
    data: nationalForecast.data || nationalAlerts.data ? {
      source: nationalForecast.data?.source || nationalAlerts.data?.source || '天气服务由和风天气驱动',
      sourceUrl: nationalForecast.data?.sourceUrl || nationalAlerts.data?.sourceUrl,
      attributions: [...new Set([...(nationalForecast.data?.attributions || []), ...(nationalAlerts.data?.attributions || [])])],
      issuedAt: nationalForecast.data?.issuedAt || nationalAlerts.data?.issuedAt || '',
      fetchedAt: nationalForecast.data?.fetchedAt || nationalAlerts.data?.fetchedAt || '',
      days: nationalForecast.data?.days || [],
      risks: nationalForecast.data?.risks || [],
      monitoredRegions: nationalForecast.data?.monitoredRegions || 0,
      failedRegions: nationalForecast.data?.failedRegions || [],
      alerts: nationalAlerts.data?.alerts || [],
      alertFailedRegions: nationalAlerts.data?.alertFailedRegions || [],
      stale: !!nationalForecast.data?.stale || !!nationalAlerts.data?.stale,
    } satisfies NationalWeather : undefined,
    loading: nationalForecast.loading || nationalAlerts.loading,
    forecastError: nationalForecast.error,
    alertsError: nationalAlerts.error,
  }), [nationalForecast.data, nationalForecast.loading, nationalForecast.error, nationalForecast.retry,
    nationalAlerts.data, nationalAlerts.loading, nationalAlerts.error, nationalAlerts.retry]);
  const safetyFeed = useApi<ConsularSafetyFeed>(degraded ? null : 'notices/consular-safety');
  const weatherFill = !__COMMERCIAL_BUILD__ && weatherVisible && !!nationalWeather.data
    && !!nationalForecast.data && !nationalWeather.loading && !nationalWeather.forecastError && !nationalForecast.data.stale;

  useEffect(() => {
    document.body.classList.add('mapbox-preview-active');
    return () => document.body.classList.remove('mapbox-preview-active');
  }, []);

  useEffect(() => {
    if (!safetyFeed.data?.syncing) return;
    const timer = window.setInterval(safetyFeed.retry, 5000);
    return () => window.clearInterval(timer);
  }, [safetyFeed.data?.syncing]);

  useEffect(() => {
    const query = search.trim();
    if (degraded || !topbarSearchOpen || query.length < 2 || !mapboxTokenConfigured) {
      setGlobalResults([]);
      setGlobalSearchLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setGlobalSearchLoading(true);
      try {
        const payload = await request<{ features?: { id?: string; text?: string; placeName?: string; type?: string; center?: [number, number] }[] }>(`geocode?q=${encodeURIComponent(query)}`, controller.signal);
        setGlobalResults((payload.features || []).filter(feature => feature.id && feature.text && feature.placeName && feature.center?.length === 2).map(feature => ({
          id: feature.id!, name: feature.text!, placeName: feature.placeName!, type: feature.type || 'place', center: feature.center as [number, number],
        })));
      } catch (error) {
        if (!controller.signal.aborted) setGlobalResults([]);
      } finally {
        if (!controller.signal.aborted) setGlobalSearchLoading(false);
      }
    }, 280);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [degraded, search, topbarSearchOpen]);

  useEffect(() => {
    if (!pendingDestination) return;
    map.current?.focusDestination?.(pendingDestination);
    setPendingDestination(undefined);
  }, [pendingDestination]);

  useEffect(() => {
    if (!mapPanel.current) return;
    const pauseWhenHidden = () => {
      if (document.visibilityState === 'hidden') setRotationPaused(true);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) setRotationPaused(true);
    });
    observer.observe(mapPanel.current);
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', pauseWhenHidden);
    };
  }, []);

  useEffect(() => {
    const closePanels = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setFiltersOpen(false);
      setWeatherDrawerOpen(false);
      setClaimsDrawerOpen(false);
      setNoticeDrawerOpen(false);
      setClaimsRegion(undefined);
    };
    window.addEventListener('keydown', closePanels);
    return () => window.removeEventListener('keydown', closePanels);
  }, []);
  const allRegions = useMemo(() => [...meta.provinces, ...meta.cities, ...meta.districts], [meta]);
  const code = city?.adcode || province?.adcode || '100000';
  const currentName = city?.name || province?.name || '全国';
  const hoverMap = useCallback((adcode?: string) => {
    if (hoveredCodeRef.current === adcode) return;
    hoveredCodeRef.current = adcode;
    setHoveredCode(adcode);
    const item = adcode ? rankingItems.current.get(adcode) : undefined;
    const container = rankingList.current;
    if (!item || !container) return;
    const rect = container.getBoundingClientRect(), row = item.getBoundingClientRect();
    if (row.top >= rect.top && row.bottom <= rect.bottom) return;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (rect.top >= 0 && rect.bottom <= window.innerHeight) item.scrollIntoView({ block: 'nearest', behavior });
    else container.scrollTo({ top: container.scrollTop + row.top - rect.top - rect.height / 2 + row.height / 2, behavior });
  }, []);
  function toggleWeatherDrawer() {
    const opening = !weatherDrawerOpen;
    setWeatherDrawerOpen(opening);
    if (opening) {
      setWeatherVisible(true);
      setHeatVisible(false);
      setFiltersOpen(false);
      setNoticeDrawerOpen(false);
      if (window.matchMedia('(max-width: 900px)').matches) setClaimsDrawerOpen(false);
    }
  }
  function toggleClaimsDrawer() {
    const opening = !claimsDrawerOpen;
    setClaimsDrawerOpen(opening);
    if (opening) {
      setHeatVisible(true);
      setWeatherVisible(false);
      setFiltersOpen(false);
      setNoticeDrawerOpen(false);
      if (window.matchMedia('(max-width: 900px)').matches) setWeatherDrawerOpen(false);
    }
  }
  function toggleFilters() {
    const opening = !filtersOpen;
    setFiltersOpen(opening);
    if (opening) {
      setClaimsDrawerOpen(false);
      setWeatherDrawerOpen(false);
      setNoticeDrawerOpen(false);
    }
  }
  function toggleNoticeDrawer() {
    const opening = !noticeDrawerOpen;
    setNoticeDrawerOpen(opening);
    if (opening) {
      setFiltersOpen(false);
      setWeatherDrawerOpen(false);
      setClaimsDrawerOpen(false);
    }
  }
  const regions = summary.data?.regions || EMPTY_REGION_STATS;
  const mapRegions: (Omit<RegionStat, 'count' | 'paidFen'> & { count: number; paidFen: number })[] = useMemo(() => regions.map(region => ({ ...region, count: region.suppressed ? 0 : region.count ?? 0, paidFen: region.suppressed ? 0 : region.paidFen ?? 0 })), [regions]);
  const list = useMemo(() => regions.filter(r => r.name.includes(listSearch)), [regions, listSearch]);
  const directProvince = meta.provinces.find(p => p.adcode === province?.adcode)?.direct;
  const title = directProvince ? '理赔汇总' : province ? '城市排行' : '省份排行';
  const forecastRisks = nationalWeather.data?.risks || EMPTY_FORECAST_RISKS;
  const scopedForecastRisks = useMemo(() => forecastRisks.filter(risk =>
    (!province || risk.provinceCode === province.adcode) && (!city || risk.regionCode === city.adcode)
  ), [forecastRisks, province, city]);
  const officialAlerts = nationalWeather.data?.alerts || EMPTY_OFFICIAL_ALERTS;
  const scopedOfficialAlerts = useMemo(() => officialAlerts.map(alert => ({
    ...alert, points: alert.points.filter(point => (!province || point.regionCode === province.adcode || allRegions.find(region => region.adcode === point.regionCode)?.provinceCode === province.adcode) && (!city || point.regionCode === city.adcode)),
  })).filter(alert => alert.points.length), [officialAlerts, province, city, allRegions]);
  const warningCount = nationalWeather.data
    ? new Set([...scopedForecastRisks.map(risk => risk.regionCode), ...scopedOfficialAlerts.flatMap(alert => alert.points.map(point => point.regionCode))]).size
    : undefined;
  const newNoticeCount = 0;
  const results = search.trim() ? allRegions.filter(r => r.name.includes(search.trim())).slice(0, 7) : [];

  const selectRegion = useCallback((region: Region) => {
    setForecastCity(region.adcode);
    setSearch(''); setListSearch(''); setFiltersOpen(false); hoverMap(undefined);
    setTopbarSearchOpen(false);
    setGlobalResults([]);
    const selectedProvince = region.level === 'province' ? region : meta.provinces.find(p => p.adcode === region.provinceCode);
    setProvince(selectedProvince);
    if (commercial && region.level === 'city') {
      setCity(region); setDistrict(undefined); setClaimsRegion(features.claimsDetails ? region : undefined);
      return;
    }
    if (commercial && region.level === 'district') {
      setCity(meta.cities.find(item => item.adcode === region.cityCode)); setDistrict(region);
      setClaimsRegion(features.claimsDetails ? region : undefined);
      return;
    }
    setCity(undefined); setDistrict(undefined);
    setClaimsRegion(region.level === 'city' && province?.adcode === region.provinceCode && features.claimsDetails ? region : undefined);
  }, [commercial, features.claimsDetails, hoverMap, meta.cities, meta.provinces, province?.adcode]);
  const registerRankingItem = useCallback((adcode: string, node: HTMLButtonElement | null) => {
    if (node) rankingItems.current.set(adcode, node);
    else rankingItems.current.delete(adcode);
  }, []);
  const highlightRegion = useCallback((adcode?: string) => map.current?.highlight?.(adcode), []);
  const selectRankingRegion = useCallback((region: RegionStat) => {
    selectRegion(region as Region);
    map.current?.focus(region as Region);
  }, [selectRegion]);
  const selectMapRegion = useCallback((region: Region) => {
    if (!degraded) selectRegion(region);
  }, [degraded, selectRegion]);
  function selectDestination(destination: GlobalDestination) {
    setSearch('');
    setGlobalResults([]);
    setTopbarSearchOpen(false);
    setPendingDestination(destination);
  }
  function goNational() { hoverMap(undefined); setProvince(undefined); setCity(undefined); setDistrict(undefined); setListSearch(''); }
  function goMapHome() {
    const alreadyNational = !province;
    goNational();
    if (alreadyNational) map.current?.home?.();
  }
  function goProvince() { if (province) setForecastCity(province.adcode); hoverMap(undefined); setCity(undefined); setDistrict(undefined); setListSearch(''); }
  function changePeriod(value: string) {
    setPeriod(value);
    setEnd(meta.latestDate);
    setStart(value === 'all' ? earliestDate || meta.latestDate : dateOffset(meta.latestDate, 1 - Number(value)));
  }
  const resetPeriod = pilot || publicTestData || commercial ? 'all' : '30';
  function renderClaimsPanel() {
    return <div className="ranking-panel" role="tabpanel"><div className="ranking-heading"><div><h3>{currentName}{title}</h3><p>{currentName}数据 · {type === 'all' ? '全部案件' : type} · {start.replaceAll('-', '.')}—{end.replaceAll('-', '.')}</p></div><span className="count-badge">{regions.length} 个地区</span></div>
      <SummaryCards summary={summary.data} commercial={commercial} pilot={pilot || publicTestData} amountMetric={features.amountMetric} amountUnit={amountUnit} amountLabel={amountLabel} glass city={province} claimsDetails={features.claimsDetails} onClaimDetails={() => province && setClaimsRegion(province)} />
      {commercial && meta.coverage && <div className="data-coverage" aria-label="商业数据覆盖质量"><p>数据批次 {meta.dataInfo?.version.slice(0, 12)} · 按{dateBasisLabel(meta.dataInfo?.dateBasis)} · 覆盖完整数据期间</p><p>纳入统计 {number(meta.coverage.includedCount)} 件 · 可定位 {number(meta.coverage.locatedCount)} 件</p><p>地点待核实 {number(meta.coverage.unknownLocationCount)} 件 · 类型未映射 {number(meta.coverage.unknownTypeCount)} 件</p><p>地域覆盖率 {meta.coverage.locationCoverageRate == null ? '—' : `${(meta.coverage.locationCoverageRate * 100).toFixed(1)}%`} · 待复核记录 {number(meta.coverage.unresolvedIssueRecords)} 件</p><small>低于展示阈值或可能由合计推算的质量指标已隐藏。</small></div>}
      <label className="list-search"><Search size={14} /><input aria-label="筛选当前地区列表" placeholder={directProvince ? '查找地区' : province ? '查找城市' : '查找省份'} value={listSearch} onChange={e => setListSearch(e.target.value)} /></label>
      <div className="ranking-columns"><span>地区 / 案件数量</span><span>{metric === 'amount' ? `${amountLabel}（${amountUnit}）` : '案件数量（件）'}</span></div>
      <div className="ranking-list" ref={rankingList} aria-busy={summary.loading}>{summary.loading ? <div className="list-placeholder">正在更新统计…</div> : summary.error ? <Failure message={summary.error} retry={summary.retry} /> : list.length ? list.map((r, index) => {
        const suppressed = !!r.suppressed || r.count == null;
        const displayedCount = suppressed ? '受限' : number(r.count ?? 0);
        const displayedValue = metric === 'amount' ? (r.paidFen == null || r.suppressed ? '受限' : money(r.paidFen)) : displayedCount;
        const countLabel = suppressed ? '样本量受限' : r.count ? `${number(r.count)} 件案件` : pilot ? '暂无可定位记录' : '暂无演示案件';
        const barValue = metric === 'amount' ? r.paidFen ?? 0 : r.count ?? 0;
        return <RankingItem key={r.adcode} region={r} index={index} disabled={degraded} active={hoveredCode === r.adcode}
          displayedValue={displayedValue} countLabel={countLabel} barValue={barValue} topValue={topValue}
          onRegister={registerRankingItem} onHighlight={highlightRegion} onSelect={selectRankingRegion} />;
      }) : <div className="empty-state"><MapPin size={28} /><p>{listSearch ? '未找到匹配地区' : '暂无下一级区划数据'}</p><small>可使用面包屑返回上一级。</small></div>}</div>
      <div className="ranking-note"><ShieldCheck size={15} /><span>{pilot || publicTestData ? `来源：真实导入批次；更新于 ${timestamp(meta.dataset?.importedAt || meta.dataInfo?.importedAt)}。${publicTestData ? '公开测试预览。' : ''}` : commercial ? '来源：正式理赔数据批次；历史分布不代表地区出险概率。' : '已按区县聚合，案件明细全部为虚拟数据。'}</span></div>
    </div>;
  }

  function renderWeatherPanel() {
    return <ForecastRiskPanel risks={scopedForecastRisks} alerts={scopedOfficialAlerts} data={nationalWeather.data}
      loading={nationalWeather.loading} forecastLoaded={!!nationalForecast.data} forecastError={nationalWeather.forecastError} alertsError={nationalWeather.alertsError}
      retryForecast={nationalForecast.retry} retryAlerts={nationalAlerts.retry}
      onSelect={risk => { const region = allRegions.find(item => item.adcode === risk.regionCode); if (region) map.current?.focus(region); }} />;
  }

  function renderConsularTopicFilter() {
    const publicItems = safetyFeed.data?.items || [];
    const categories = [...new Set(publicItems.map(item => item.topicCategory).filter((category): category is ConsularTopicCategory => !!category))];
    const categoryOptions = [
      { value: 'all' as const, label: `全部主题（${publicItems.length}）` },
      ...categories.map(category => ({ value: category, label: `${consularTopicLabels[category]}（${publicItems.filter(item => item.topicCategory === category).length}）` })),
    ];
    const selectedCategoryLabel = noticeCategory === 'all' ? '全部主题' : consularTopicLabels[noticeCategory];
    return <div className="mapbox-notice-filter">
      <GlassMenu>
        <GlassMenuTrigger render={<GlassButton className="mapbox-notice-filter-trigger" material="clear" appearance="light" radius={10} refraction={10} motion="reduced" aria-label="主题" title={`筛选主题：${selectedCategoryLabel}`} />}>
          <ChevronDown size={14} aria-hidden="true" />
        </GlassMenuTrigger>
        <GlassMenuContent className="mapbox-notice-filter-menu" material="clear" appearance="light" radius={12} refraction={12} motion="reduced" align="start">
          {categoryOptions.map(option => <GlassMenuItem className={option.value === noticeCategory ? 'is-selected' : ''} key={option.value} onClick={() => { setNoticeCategory(option.value); setNoticePage(0); }}>{option.label}</GlassMenuItem>)}
        </GlassMenuContent>
      </GlassMenu>
    </div>;
  }

  function renderConsularSafetyFeed() {
    const feed = safetyFeed.data;
    const unavailable = !!safetyFeed.error || !!feed?.lastError;
    const publicItems = feed?.items || [];
    const items = noticeCategory === 'all' ? publicItems : publicItems.filter(item => item.topicCategory === noticeCategory);
    const pageCount = Math.ceil(items.length / consularNoticePageSize);
    const currentPage = pageCount ? Math.min(noticePage, pageCount - 1) : 0;
    const pageItems = items.slice(currentPage * consularNoticePageSize, (currentPage + 1) * consularNoticePageSize);
    return <div className="mapbox-notice-feed">
      <div className="mapbox-notice-list" aria-busy={safetyFeed.loading} ref={noticeList}>
        {items.length ? pageItems.map(notice => {
          const excerpt = Array.from(notice.content).slice(0, 120).join('');
          const category = notice.topicCategory || 'other_risk';
          const noticeType = notice.noticeType || 'safety_reminder';
          const statusLabel = noticeType === 'do_not_travel' ? '重点关注' : noticeType === 'safety_reminder' ? '安全提醒' : '官方提示';
          return <article className="mapbox-notice-item" key={notice.sourceId}>
            <div className="mapbox-notice-meta">
              <div className="mapbox-notice-meta-main">
                <span className={`mapbox-notice-level mapbox-notice-level--reminder mapbox-notice-level--${category}`} aria-label={`提醒主题：${consularTopicLabels[category]}`} title="主题按标题关键词归类">{consularTopicLabels[category]}</span>
                <span className="mapbox-notice-location">{notice.country === '全球' ? notice.consulateName : [notice.country, notice.consulateName].filter(Boolean).join(' · ')}<time dateTime={notice.publishedAt}> · {notice.publishedAt.slice(5, 10)}</time></span>
              </div>
              <span className={`mapbox-notice-status mapbox-notice-status--${noticeType}`} title={noticeType === 'do_not_travel' ? '根据标题中的官方前往提示分类' : '官方安全提醒'}>{statusLabel}</span>
            </div>
            <a className="mapbox-notice-title" href={notice.sourceUrl} target="_blank" rel="noopener noreferrer">{notice.title}</a>
            <p>{excerpt}{Array.from(notice.content).length > 120 ? '…' : ''}</p>
            {(notice.validityBasis === 'official_date' && notice.officialEffectiveTo || notice.validityBasis === 'source_confirmed_no_end' || notice.validityBasis === 'manual_override') && <small className="mapbox-notice-validity">
              {notice.validityBasis === 'official_date' && notice.officialEffectiveTo && `官方适用至 ${notice.officialEffectiveTo.slice(0, 10)}`}
              {notice.validityBasis === 'source_confirmed_no_end' && `官方原文未注明有效期 · 最近核验 ${notice.lastSeenInListingAt?.slice(0, 10) || '—'}`}
              {notice.validityBasis === 'manual_override' && `经人工复核展示 · 复核至 ${notice.reviewAt?.slice(0, 10) || '另行确认'}`}
            </small>}
            <div className="mapbox-notice-card-footer">
              <span>来源：{notice.consulateName || '官方来源'}</span>
              <a href={notice.sourceUrl} target="_blank" rel="noopener noreferrer">查看原文 <ChevronRight size={14} aria-hidden="true" /></a>
            </div>
          </article>;
        }) : <div className="mapbox-notice-empty"><Globe2 size={22} /><h3>{safetyFeed.loading ? '正在加载安全提醒' : safetyFeed.data?.syncing ? '正在更新官方来源' : unavailable ? '安全提醒暂不可用' : '暂无安全提醒'}</h3><p>{safetyFeed.data?.syncing ? '采集完成后将自动更新列表。' : unavailable ? '请稍后重试；可通过官网来源查看最新内容。' : '栏目当前没有可展示的安全提醒。'}</p></div>}
      </div>
      {pageCount > 1 && <nav className="mapbox-notice-pagination" aria-label="安全提醒分页">
        <button type="button" aria-label="上一页安全提醒" title="上一页" disabled={currentPage === 0} onClick={() => { setNoticePage(currentPage - 1); noticeList.current?.scrollTo({ top: 0 }); }}><ChevronLeft size={16} /></button>
        <span aria-live="polite">第 {currentPage + 1} / {pageCount} 页 · {items.length} 条</span>
        <button type="button" aria-label="下一页安全提醒" title="下一页" disabled={currentPage >= pageCount - 1} onClick={() => { setNoticePage(currentPage + 1); noticeList.current?.scrollTo({ top: 0 }); }}><ChevronRight size={16} /></button>
      </nav>}
      <footer className="mapbox-notice-source">
        <details>
          <summary>监测来源：{feed?.sourceCount || feed?.sourceUrls?.length || 1} 个官方站点</summary>
          <span>{(feed?.sourceUrls || [feed?.sourceUrl || 'https://cs.mfa.gov.cn/aqtx/']).map(url => <a key={url} href={url} target="_blank" rel="noopener noreferrer">{new URL(url).hostname.replace('.china-consulate.gov.cn', '')}</a>)}</span>
        </details>
        <span>{safetyFeed.error ? '接口暂不可用 · 最近成功' : feed?.lastError ? '同步暂不可用 · 最近成功' : '最近同步'} {fullTimestamp(feed?.lastSuccessAt)}</span>
      </footer>
    </div>;
  }

  const topValue = useMemo(() => Math.max(1, ...mapRegions.map(r => Number(metric === 'amount' ? r.paidFen : r.count))), [mapRegions, metric]);

  function renderMapStage() {
    return <div className="map-stage">
      {summary.error ? <Failure message={summary.error} retry={summary.retry} /> : <Suspense fallback={<div className="map-status"><span className="spinner" />正在加载地图…</div>}>
        {mapboxTokenConfigured
          ? <MapboxMapView ref={map} code={code} wholeRegion={!!directProvince} regions={mapRegions} allRegions={allRegions} warnings={EMPTY_WARNINGS} forecastRisks={forecastRisks} officialAlerts={scopedOfficialAlerts} forecastReady={!!nationalWeather.data} metric={metric} heatVisible={heatVisible && !degraded} weatherVisible={weatherFill} canNavigate={!degraded} commercial={commercial || degraded} language={mapLanguage} rotationPaused={rotationPaused} onSelect={selectMapRegion} onHover={hoverMap} busy={summary.loading || !validDates} />
          : <div className="map-container mapbox-container mapbox-placeholder" role="alert"><div className="mapbox-setup-message"><strong>Mapbox 地球视图需要访问令牌</strong><span>在 .env.local 设置 VITE_MAPBOX_ACCESS_TOKEN 后重启服务</span></div></div>}
      </Suspense>}
      <div className="map-controls"><button aria-label="放大地图" title="放大" onClick={() => map.current?.zoom(1.3)}><Plus size={18} /></button><button aria-label="缩小地图" title="缩小" onClick={() => map.current?.zoom(1 / 1.3)}><Minus size={18} /></button><button aria-label="重置地图视角" title="重置视角" onClick={() => map.current?.reset()}><LocateFixed size={18} /></button><button aria-label={rotationPaused ? '恢复地球旋转' : '暂停地球旋转'} title={rotationPaused ? '恢复地球旋转' : '暂停地球旋转'} aria-pressed={rotationPaused} onClick={() => setRotationPaused(paused => !paused)}>{rotationPaused ? <Lock size={17} /> : <Unlock size={17} />}</button><button aria-label="全屏地图" title="全屏地图" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void mapPanel.current?.requestFullscreen().catch(() => {}); }}><Maximize size={16} /></button></div>
    </div>;
  }

  function renderMapboxThresholdLegend() {
    if (!heatVisible && !weatherVisible) return null;
    const weatherMode = weatherVisible;
    const colors = weatherMode ? ['#e56b5d', '#f1b85b', '#eaf2f8'] : [...mapboxHeatAreaColors].reverse();
    const labels = weatherMode ? ['极端风险', '重点风险', '常态'] : ['极高', '高', '中', '低', '极低'];
    const description = weatherMode ? '天气风险阈值' : `理赔${metric === 'amount' ? amountLabel : '案件数量'}阈值`;
    return <aside className={`mapbox-threshold-legend${weatherMode ? ' is-weather' : ' is-claims'}`} aria-label={description}>
      <div className="mapbox-threshold-scale" role="img" aria-label={`${description}：${labels.join('、')}`}>
        <div className="mapbox-threshold-labels">{labels.map(label => <span key={label}>{label}</span>)}</div>
        <div className="mapbox-threshold-bar" style={{ background: `linear-gradient(to bottom, ${colors.join(', ')})` }} aria-hidden="true" />
      </div>
    </aside>;
  }

  const searchResultContent = <>
    {results.length > 0 && <div className="map-search-result-group"><span>中国行政区</span>{results.map(r => <button type="button" key={r.adcode} onClick={() => selectRegion(r)}><MapPin size={14} /><span>{r.name}<small>{meta.provinces.find(p => p.adcode === r.provinceCode)?.name} · {r.level === 'district' ? '区县' : r.level === 'city' ? '城市' : '省级'}</small></span><ChevronRight size={14} /></button>)}</div>}
    {globalResults.length > 0 && <div className="map-search-result-group"><span>全球目的地</span>{globalResults.map(destination => <button type="button" key={destination.id} onClick={() => selectDestination(destination)}><Globe2 size={14} /><span>{destination.name}<small>{destination.placeName}</small></span><ChevronRight size={14} /></button>)}</div>}
    {!results.length && !globalResults.length && <p>{globalSearchLoading ? '正在搜索全球目的地…' : mapboxTokenConfigured ? '未找到匹配目的地' : 'Mapbox Token 未配置，暂只能搜索中国行政区'}</p>}
  </>;
  const mapboxSearch = <div className={`map-nav-search${topbarSearchOpen ? ' is-open' : ''}`}>
    {topbarSearchOpen
      ? <><Search size={16} aria-hidden="true" /><input autoFocus aria-label="搜索省市区县" placeholder="搜索全球目的地" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); setTopbarSearchOpen(false); } }} />
        <GlassButton className="map-nav-icon" size="icon" material="clear" radius={11} aria-label="关闭搜索" title="关闭搜索" onClick={() => { setSearch(''); setGlobalResults([]); setTopbarSearchOpen(false); }}><X size={15} /></GlassButton>
        {search.trim() && <GlassSurface className="search-results map-nav-search-results" material="clear" appearance="light" radius={14} refraction={16} motion="reduced" interactive={false}>{searchResultContent}</GlassSurface>}
      </>
      : <GlassButton className="map-nav-icon" size="icon" material="clear" radius={11} aria-label="搜索目的地" title="搜索目的地" onClick={() => setTopbarSearchOpen(true)}><Search size={17} /></GlassButton>}
  </div>;

  const filterControls = !degraded && <div className="mapbox-filter-controls">
    <label>{pilot || publicTestData ? `${dateBasisLabel(meta.dataset?.dateBasis || (publicTestData ? 'closed' : undefined))}范围` : '统计周期'}<select aria-label="统计周期" value={period} onChange={e => changePeriod(e.target.value)}>{hasAllPeriod && <option value="all">全部历史</option>}<option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option><option value="180">近 180 天</option></select></label>
    <span className="range-label">{start.replaceAll('-', '.')} — {end.replaceAll('-', '.')}</span>
    <label>案件类型<select aria-label="案件类型" value={type} onChange={e => setType(e.target.value)}><option value="all">全部类型</option>{meta.claimTypes.map(t => <option key={t}>{t}</option>)}</select></label>
    <GlassButton className="text-button filter-reset" material="clear" radius={9} onClick={() => { changePeriod(resetPeriod); setType('all'); }}>重置筛选</GlassButton>
    {!validDates && <p className="inline-error" role="alert">请选择有效日期，开始日期不能晚于结束日期。</p>}
  </div>;

  return <main className={`map-workspace${pilot || publicTestData ? ' pilot-workspace' : ''} mapbox-workspace-active${topbarSearchOpen ? ' map-search-open' : ''}`} data-weather-open={weatherDrawerOpen} data-claims-open={claimsDrawerOpen} data-controls-open={filtersOpen} data-notices-open={noticeDrawerOpen}>
    {meta.dataset?.previewOnly && <div className="pilot-preview-banner" role="status">本机预览：当前显示最新接入的暂存批次，尚未审核发布，不代表线上数据。</div>}
    {degraded && <div className="service-degraded-banner" role="status"><span>基础地图已打开；理赔、天气和资讯数据接口暂不可用，未展示缓存或演示业务数据。</span><button type="button" className="text-button" onClick={onRetryMeta}><RefreshCw size={14} />重新连接</button></div>}
    <section className="map-panel panel mapbox-preview-panel" ref={mapPanel}>
      <GlassScene className="mapbox-glass-scene" material="clear" appearance="light" motion="full" maxSurfaces={32}>
        <GlassContent className="mapbox-glass-content">{renderMapStage()}</GlassContent>
        <header className="mapbox-topbar">
          <div className="mapbox-brand"><a className="mapbox-brand-image" href="https://www.baoyouwang.com/" aria-label="访问保游网"><img src="/brand/baoyou-logo-ai-transparent.png" alt="" /></a><a className="mapbox-brand-name" href="https://www.baoyouwang.com/">保游网</a><span className="mapbox-brand-divider" aria-hidden="true" /><h1><button type="button" onClick={goMapHome}>旅行风险地图</button></h1>{(meta.dataset?.previewOnly || publicTestData) && <span className="pilot-preview-badge" aria-label={publicTestData ? '公开测试版，数据按负责人授权公开，仅作演示预览。' : 'Beta 版，仅供本机预览；最新接入批次尚未审核或发布。'} title={publicTestData ? '公开测试快照，与正式商业版隔离。' : '最新接入批次尚未审核或发布，仅供本机预览。'}>Beta 版</span>}</div>
          <div className="mapbox-hierarchy">{(province || city) && <Breadcrumbs province={province} city={city} onNational={goMapHome} onProvince={goProvince} />}</div>
          <nav className="mapbox-top-nav" aria-label="地图导航">
            {mapboxSearch}
            <GlassButton className="mapbox-top-action" material="clear" radius={11} aria-label={mapLanguage === 'zh-Hans' ? '切换地图为英文' : '切换地图为中文'} title={mapLanguage === 'zh-Hans' ? '切换地图为英文' : '切换地图为中文'} aria-pressed={mapLanguage === 'zh-Hans'} onClick={() => setMapLanguage(language => language === 'zh-Hans' ? 'en' : 'zh-Hans')}><Languages size={16} /><span>{mapLanguage === 'zh-Hans' ? 'English' : '中文'}</span></GlassButton>
            {weatherEnabled && <GlassButton className={`mapbox-top-action${weatherDrawerOpen ? ' is-active' : ''}`} material="clear" radius={11} aria-label="天气 API" title="天气 API" aria-pressed={weatherDrawerOpen} onClick={toggleWeatherDrawer}><CloudSun size={16} /><span>天气</span>{warningCount !== undefined && <small>{warningCount}</small>}</GlassButton>}
            <GlassButton className={`mapbox-top-action${claimsDrawerOpen ? ' is-active' : ''}`} material="clear" radius={11} aria-label="理赔数据" title={degraded ? '业务数据连接恢复后可查看' : '理赔数据'} aria-pressed={claimsDrawerOpen} disabled={degraded} onClick={toggleClaimsDrawer}><FileText size={16} /><span>理赔</span></GlassButton>
            <GlassButton className={`mapbox-top-action mapbox-control-trigger${filtersOpen ? ' is-active' : ''}`} material="clear" radius={11} aria-label="地图控制" title="地图控制" disabled={degraded} aria-expanded={filtersOpen} aria-controls="mapbox-controls-popover" onClick={toggleFilters}><SlidersHorizontal size={16} /><span>控制</span>{(type !== 'all' || period !== '30') && <i />}</GlassButton>
            <GlassButton className={`mapbox-top-action${noticeDrawerOpen ? ' is-active' : ''}`} material="clear" radius={11} aria-label="资讯与公告" title={degraded ? '业务数据连接恢复后可查看' : '资讯与公告'} disabled={degraded} aria-expanded={noticeDrawerOpen} aria-controls="mapbox-notice-drawer" onClick={toggleNoticeDrawer}><Bell size={16} /><span>资讯</span>{newNoticeCount > 0 && <small className="mapbox-notice-count" aria-label={`${newNoticeCount} 条新消息`}>{newNoticeCount > 99 ? '99+' : newNoticeCount}</small>}</GlassButton>
          </nav>
        </header>

        <GlassSurface id="mapbox-controls-popover" className="mapbox-controls-popover" role="region" aria-label="地图控制" material="clear" appearance="light" radius={20} refraction={24} interactive={false} data-open={filtersOpen} aria-hidden={!filtersOpen} inert={!filtersOpen}>
          <div className="mapbox-popover-heading"><div><span>MAP CONTROLS</span><h2><SlidersHorizontal size={16} />图层与筛选</h2></div><GlassButton className="icon-button" size="icon-sm" material="clear" radius={10} aria-label="关闭地图控制" onClick={() => setFiltersOpen(false)}><X size={17} /></GlassButton></div>
          <div className="mapbox-layer-controls">
            <div className="mapbox-layer-control"><span><Layers size={16} /><span><strong>理赔热力</strong><small>按地区显示历史案件分布</small></span></span><Switch.Root className="stretch-pill-switch-root" checked={heatVisible && !weatherFill} aria-label="显示理赔热力图层" onCheckedChange={checked => { setHeatVisible(checked); if (checked) setWeatherVisible(false); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setHeatVisible(!(heatVisible && !weatherFill)); if (!(heatVisible && !weatherFill)) setWeatherVisible(false); } }}><StretchPillToggle size={54} autoplay={false} mode="plain" visualOnly checked={heatVisible && !weatherFill} onCheckedChange={checked => { setHeatVisible(checked); if (checked) setWeatherVisible(false); }} advanced={{ trackHeight: 44.444, knobWidth: 55, knobInset: 50 }} /></Switch.Root></div>
            {weatherEnabled && <div className="mapbox-layer-control"><span><CloudSun size={16} /><span><strong>天气风险</strong><small>预报关注范围与官方预警点</small></span></span><Switch.Root className="stretch-pill-switch-root" checked={weatherVisible} aria-label="显示天气风险图层" onCheckedChange={checked => { setWeatherVisible(checked); setHeatVisible(!checked); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setWeatherVisible(!weatherVisible); setHeatVisible(weatherVisible); } }}><StretchPillToggle size={54} autoplay={false} mode="plain" visualOnly checked={weatherVisible} onCheckedChange={checked => { setWeatherVisible(checked); setHeatVisible(!checked); }} onColor="#28b7aa" advanced={{ trackHeight: 44.444, knobWidth: 55, knobInset: 50 }} /></Switch.Root></div>}
          </div>
          {features.amountMetric && <div className="mapbox-metric-control"><span>热力指标</span><div className="segmented" aria-label="热力指标"><GlassButton material="clear" radius={9} className={metric === 'amount' ? 'active' : ''} aria-pressed={metric === 'amount'} onClick={() => setMetric('amount')}>{amountLabel}</GlassButton><GlassButton material="clear" radius={9} className={metric === 'count' ? 'active' : ''} aria-pressed={metric === 'count'} onClick={() => setMetric('count')}>案件数量</GlassButton></div></div>}
          {filterControls}
        </GlassSurface>

        {weatherEnabled && <GlassSurface className="mapbox-data-drawer mapbox-weather-drawer" material="clear" appearance="light" radius={20} refraction={36} motion="reduced" interactive={false} data-open={weatherDrawerOpen} aria-hidden={!weatherDrawerOpen} inert={!weatherDrawerOpen}>
          <div className="mapbox-drawer-header"><div><span>WEATHER OUTLOOK</span><h2><CloudSun size={17} />天气风险</h2></div><span className="mapbox-drawer-count">{warningCount === undefined ? '加载中' : `${warningCount} 个重点点位`}</span><GlassButton className="icon-button" size="icon-sm" material="clear" radius={10} aria-label="关闭天气面板" onClick={() => setWeatherDrawerOpen(false)}><X size={18} /></GlassButton></div>
          <div className="mapbox-drawer-body mapbox-weather-body">{renderWeatherPanel()}<section className="mapbox-forecast-block"><div className="mapbox-forecast-heading"><div><h3>未来 7 天</h3><p>目的地天气预报</p></div><ForecastLocationPicker regions={allRegions} value={forecastCity} onChange={setForecastCity} compact /></div><Forecast cityCode={forecastCity} compact glass qweather /></section></div>
        </GlassSurface>}

        <GlassSurface className="mapbox-data-drawer mapbox-claims-drawer" material="clear" appearance="light" radius={20} refraction={36} motion="reduced" interactive={false} data-open={claimsDrawerOpen} aria-hidden={!claimsDrawerOpen} inert={!claimsDrawerOpen}>
          <div className="mapbox-drawer-header"><div><span>CLAIMS INSIGHTS</span><h2><FileText size={16} />理赔数据</h2></div><span className="mapbox-drawer-count">{regions.length} 个地区</span><GlassButton className="icon-button" size="icon-sm" material="clear" radius={10} aria-label="关闭理赔面板" onClick={() => setClaimsDrawerOpen(false)}><X size={18} /></GlassButton></div>
          <div className="mapbox-drawer-body mapbox-claims-body">{renderClaimsPanel()}</div>
        </GlassSurface>

        <GlassSurface id="mapbox-notice-drawer" className="mapbox-data-drawer mapbox-notice-drawer" role="region" aria-label="资讯与公告" material="clear" appearance="light" radius={20} refraction={36} motion="reduced" interactive={false} data-open={noticeDrawerOpen} aria-hidden={!noticeDrawerOpen} inert={!noticeDrawerOpen}>
          <div className="mapbox-drawer-header"><div><span>UPDATES</span><h2><Bell size={16} />资讯与公告</h2></div><GlassButton className="icon-button" size="icon-sm" material="clear" radius={10} aria-label="关闭资讯与公告" onClick={() => setNoticeDrawerOpen(false)}><X size={18} /></GlassButton></div>
          <div className="mapbox-notice-tabs-root">
            <div className="mapbox-notice-tabs" role="tablist" aria-label="资讯类别">
              <button type="button" role="tab" id="mapbox-notice-tab-international" aria-selected={noticeTab === 'international'} aria-controls="mapbox-notice-content" onClick={() => setNoticeTab('international')}><Globe2 size={15} />国际动态</button>
              {noticeTab === 'international' && renderConsularTopicFilter()}
              <button type="button" role="tab" id="mapbox-notice-tab-project" aria-selected={noticeTab === 'project'} aria-controls="mapbox-notice-content" onClick={() => setNoticeTab('project')}><Megaphone size={15} />项目公告</button>
            </div>
          </div>
          <div className="mapbox-notice-content" id="mapbox-notice-content" role="tabpanel" aria-labelledby={noticeTab === 'international' ? 'mapbox-notice-tab-international' : 'mapbox-notice-tab-project'}>
            {noticeTab === 'international'
              ? renderConsularSafetyFeed()
              : <div className="mapbox-notice-empty"><Megaphone size={22} /><h3>暂无项目公告</h3><p>项目公告发布后会显示在这里</p></div>}
          </div>
        </GlassSurface>
        {renderMapboxThresholdLegend()}
      </GlassScene>
    </section>

    {features.claimsDetails && district && <DistrictDrawer key={district.adcode} district={district} meta={meta} filters={{ start, end, type }} qweather onType={setType} onClose={() => setDistrict(undefined)} />}
    {features.claimsDetails && claimsRegion && <RegionClaimsDialog key={claimsRegion.adcode} region={claimsRegion} meta={meta} filters={{ start, end, type }} onClose={() => setClaimsRegion(undefined)} />}
  </main>;
}

function ForecastRiskPanel({ risks, alerts, data, loading, forecastLoaded, forecastError, alertsError, retryForecast, retryAlerts, onSelect }: {
  risks: ForecastRisk[];
  alerts: OfficialWeatherAlert[];
  data?: NationalWeather;
  loading: boolean;
  forecastLoaded: boolean;
  forecastError: string;
  alertsError: string;
  retryForecast: () => void;
  retryAlerts: () => void;
  onSelect: (risk: ForecastRisk) => void;
}) {
  const forecastUnavailable = !!forecastError || !!data && data.monitoredRegions === 0;
  const alertsUnavailable = !!alertsError || !!data && alerts.length === 0 && data.alertFailedRegions.length === 31;
  return <div className="weather-panel forecast-risk-panel" role="tabpanel">
    <div className="forecast-risk-section-heading forecast-risk-panel-heading"><h3>保游提示未来 7 天重点天气</h3>{data && risks.length ? <span>{new Set(risks.map(risk => risk.regionCode)).size} 个地区 · {new Set(risks.map(risk => risk.date)).size} 个天气日</span> : null}</div>
    {loading && !data && !forecastError && !alertsError && <p>正在汇总全国天气…</p>}
    <section className="forecast-risk-section">
      {forecastError ? <Failure message={forecastError} retry={retryForecast} /> : forecastUnavailable
        ? <p className="weather-empty-inline" role="status">预报数据暂不可用，当前无法判断未来 7 天重点天气。</p>
        : risks.length ? <div className="warning-list">{risks.slice(0, 8).map(risk => <button className="warning-card forecast-risk-card" key={risk.id} onClick={() => onSelect(risk)}><div className={`warning-icon forecast-${risk.severity}`}><WeatherIcon kind={risk.kind} conditionCode={risk.conditionCode} size={24} /></div><div><strong>{risk.regionName}<span className={`forecast-risk-level forecast-risk-${risk.severity}`}>{risk.severity === 'extreme' ? '极端天气' : '重点关注'}</span></strong><h4>{risk.title} · {risk.date.slice(5).replace('-', '/')}</h4><p>{risk.reason}</p><small>{risk.forecastLocation}</small></div><ChevronRight size={14} /></button>)}</div>
        : data ? <p className="weather-empty-inline">{data.failedRegions.length ? `当前仅成功查询 ${data.monitoredRegions}/31 个代表点，未发现重点天气；结果不完整。` : '未来 7 天暂无达到重点阈值的天气。'}</p> : null}
      {!!data?.failedRegions.length && !forecastUnavailable && !forecastError && <p className="weather-empty-inline">{data.failedRegions.length} 个代表点更新失败，预测结果可能不完整。</p>}
    </section>
    <OfficialAlertSection alerts={alerts} data={data} unavailable={alertsUnavailable} error={alertsError} retry={retryAlerts} />
    {data && <><p className="weather-source">{data.source} · 更新于 {timestamp(data.issuedAt)}{data.stale && <strong> · 当前更新失败，显示最近成功的数据；预警仅保留仍在有效期内的记录</strong>}<br />按 31 个省级代表点查询；预测及预警均不代表整个行政区。</p>{data.attributions?.map(source => <p className="weather-source" key={source}>{/^https?:\/\//.test(source) ? <a href={source} target="_blank" rel="noopener noreferrer">{source}</a> : source}</p>)}</>}
  </div>;
}
function OfficialAlertSection({ alerts, data, unavailable, error, retry }: { alerts: OfficialWeatherAlert[]; data?: NationalWeather; unavailable: boolean; error: string; retry: () => void }) {
  return <section className="official-alert-section"><div className="forecast-risk-section-heading"><h4>当前官方预警</h4><span>{unavailable ? '实时查询不可用' : `${alerts.length} 条有效预警`}</span></div>
    {error ? <Failure message={error} retry={retry} /> : null}
    {data?.alertFailedRegions.length ? <p className="weather-empty-inline">{data.alertFailedRegions.length} 个代表点查询失败，列表可能不完整。</p> : null}
    {alerts.length ? <div className="official-alert-list">{alerts.map(alert => <article className="official-alert-card" key={alert.id} style={{ borderLeftColor: `rgba(${alert.color.red}, ${alert.color.green}, ${alert.color.blue}, ${alert.color.alpha})` }}>
      <div className="official-alert-heading"><div className="official-alert-title"><span className="official-alert-icon" style={{ color: `rgba(${alert.color.red}, ${alert.color.green}, ${alert.color.blue}, 1)` }}><WeatherIcon kind={officialAlertIconKind(alert)} size={16} /></span><strong>{alert.headline}</strong></div><span style={{ color: `rgba(${alert.color.red}, ${alert.color.green}, ${alert.color.blue}, 1)` }}>{officialSeverityLabel(alert.severity, alert.colorCode)}</span></div>
      <OfficialAlertDescription key={alert.id} description={alert.description} />
      <small>{alert.senderName || '发布机构未提供'} · 生效 {timestamp(alert.effectiveTime)} · 预计失效 {timestamp(alert.expireTime)}</small>
      <small>命中代表点：{alert.points.map(point => point.regionName).join('、')}</small>
      {alert.criteria && <details><summary>预警标准</summary><p>{alert.criteria}</p></details>}
      {alert.instruction && <details><summary>官方防御指南</summary><p>{alert.instruction}</p></details>}
    </article>)}</div> : unavailable ? <p className="weather-empty-inline" role="status">官方预警查询暂不可用，不能据此判断当前没有预警。</p> : <p className="weather-empty-inline">{data?.alertFailedRegions.length ? '因部分代表点失败，暂未查询到有效预警；结果不完整。' : '代表点当前未查询到有效官方预警。'}</p>}
  </section>;
}
function OfficialAlertDescription({ description }: { description: string }) {
  const [expanded, setExpanded] = useState(false);
  const characters = Array.from(description);
  const canExpand = characters.length > officialAlertDescriptionLimit;
  return <p className="official-alert-description">
    {canExpand && !expanded ? `${characters.slice(0, officialAlertDescriptionLimit).join('')}…` : description}
    {canExpand && <button className="official-alert-expand" type="button" aria-label={expanded ? '收起预警内容' : '展开完整预警内容'} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>}
  </p>;
}
function Forecast({ cityCode, compact = false, glass = false, qweather = false }: { cityCode: string; compact?: boolean; glass?: boolean; qweather?: boolean }) {
  const forecast = useApi<Weather>(`weather?city=${cityCode}${qweather ? '' : '&source=demo'}`);
  if (forecast.error) return <Failure message={forecast.error} retry={forecast.retry} />;
  if (!forecast.data) return <div className="forecast-loading" role="status">正在加载目的地天气…</div>;
  const Days = glass ? GlassSurface : 'div';
  return <><Days className={`forecast-days ${compact ? 'compact' : ''}`} {...(glass ? { material: 'clear' as const, radius: 12, refraction: 8, interactive: false } : {})}>{forecast.data.days.map((day, i) => <div className={`forecast-day ${i === 0 ? 'today' : ''}`} key={day.date}><div>{i === 0 ? '今天' : new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(`${day.date}T12:00:00+08:00`))}<small>{day.date.slice(5).replace('-', '/')}</small></div><WeatherIcon kind={day.icon} conditionCode={day.conditionCode} size={compact ? 23 : 30} /><span>{day.condition}</span><strong>{day.min}° <span>/</span> {day.max}°</strong><small>{day.wind}</small></div>)}</Days><p className="forecast-source">{forecast.data.sourceUrl ? <a href={forecast.data.sourceUrl} target="_blank" rel="noopener noreferrer">{forecast.data.source}</a> : forecast.data.source} · 更新于 {timestamp(forecast.data.issuedAt)}{forecast.data.stale && <strong> · 天气数据已过期，请稍后刷新</strong>}</p></>;
}

function Modal({ children, onClose, className, label }: { children: React.ReactNode; onClose: () => void; className: string; label: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current!; d.showModal(); const previous = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { d.close(); document.body.style.overflow = previous; }; }, []);
  return <dialog className={className} ref={dialog} aria-label={label} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === e.currentTarget) { const rect = e.currentTarget.getBoundingClientRect(); if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) onClose(); } }}>{children}</dialog>;
}
function RegionClaimsDialog({ region, meta, filters, onClose }: { region: Region; meta: Meta; filters: { start: string; end: string; type: string }; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [drawerType, setDrawerType] = useState(filters.type);
  const effectivePage = drawerType === filters.type ? page : 1;
  const cases = useApi<CommercialClaimPage>(`risk/claims?${queryString({ ...filters, type: drawerType, province: region.adcode === NATIONAL_REGION.adcode ? undefined : region.provinceCode, city: region.level === 'city' ? region.adcode : undefined, district: region.level === 'district' ? region.adcode : undefined, page: effectivePage, pageSize: 8 })}`);
  const provinceName = meta.provinces.find(province => province.adcode === region.provinceCode)?.name;
  function changeType(value: string) { setPage(1); setDrawerType(value); }
  return <Modal className="city-claims-dialog" label={`${region.name}报案明细`} onClose={onClose}>
    <div className="city-claims-header"><div><div className="eyebrow">CLAIM DETAILS</div><h2>{region.name}<span>报案明细</span></h2><p>{region.level === 'city' ? `${provinceName} / ${region.name}` : `${region.name}省级汇总范围`}</p></div><button className="icon-button" aria-label={`关闭${region.name}报案明细`} onClick={onClose}><X size={20} /></button></div>
     <div className="city-claims-body"><div className="city-claims-scope"><span>统计范围</span><strong>{filters.start} 至 {filters.end}</strong><span>案件类型</span><label><select aria-label="明细案件类型" value={drawerType} onChange={event => changeType(event.target.value)}><option value="all">全部类型</option>{meta.claimTypes.map(claimType => <option key={claimType}>{claimType}</option>)}</select></label></div>
      <div className="drawer-section-heading"><h3>案件明细</h3>{cases.data && <span className="count-badge">共 {number(cases.data.total)} 件</span>}</div>
      <div className="table-description"><span>按{dateBasisLabel(meta.dataset?.dateBasis || meta.dataInfo?.dateBasis)}</span><span><ArrowDown size={12} />{meta.features?.amountMetric ? '理赔金额合计降序' : '按地区与日期排序'}</span></div>
      {cases.error ? <Failure message={cases.error} retry={cases.retry} /> : cases.loading ? <div className="list-placeholder" role="status">正在加载案件明细…</div> : cases.data?.total ? <><div className="claims-table"><table><thead><tr><th>{claimDateLabel(meta.dataset || meta.dataInfo)}</th><th>案件类型</th><th>活动类型</th>{meta.features?.amountMetric && <th>理赔金额</th>}</tr></thead><tbody>{cases.data.items.map(claim => <tr key={claim.id}><td>{claimDate(claim, meta.dataset || meta.dataInfo)}</td><td><span className="claim-type">{claim.type}</span></td><td>{claim.activityType}</td>{meta.features?.amountMetric && <td>{money(claim.paidFen || 0, false)}</td>}</tr>)}</tbody></table></div><div className="pagination"><span>共 {number(cases.data.total)} 件</span><div><button className="icon-button" aria-label="上一页案件" disabled={page <= 1} onClick={() => setPage(value => value - 1)}><ChevronLeft size={16} /></button><span>{page} / {Math.max(1, Math.ceil(cases.data.total / 8))}</span><button className="icon-button" aria-label="下一页案件" disabled={page * 8 >= cases.data.total} onClick={() => setPage(value => value + 1)}><ChevronRight size={16} /></button></div></div></> : <div className="empty-state"><FileText size={32} /><p>当前条件下暂无匹配记录</p></div>}
    </div>
  </Modal>;
}
function DistrictDrawer({ district, meta, filters, qweather, onType, onClose }: { district: Region; meta: Meta; filters: { start: string; end: string; type: string; unallocated?: '1' }; qweather: boolean; onType: (type: string) => void; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [drawerType, setDrawerType] = useState(filters.type);
  const effectivePage = drawerType === filters.type ? page : 1;
  const forecastCode = district.level === 'city' ? district.adcode : district.cityCode || district.provinceCode;
  const regionPath = [...new Set([meta.provinces.find(p => p.adcode === district.provinceCode)?.name, meta.cities.find(c => c.adcode === district.cityCode)?.name, district.name].filter(Boolean))].join(' / ');
  const cases = useApi<CommercialClaimPage>(`risk/claims?${queryString({ ...filters, ...(district.adcode === '100000' ? {} : district.level === 'province' ? { province: district.adcode } : district.level === 'city' ? { city: district.adcode } : { district: district.adcode }), page: effectivePage, pageSize: 8 })}`);
  function changeType(value: string) { setPage(1); setDrawerType(value); onType(value); }
  const datasetDateLabel = dateBasisLabel(meta.dataset?.dateBasis || meta.dataInfo?.dateBasis);
  const amountAvailable = meta.features?.amountMetric ?? (meta.mode !== 'commercial');
  const amountTotal = cases.data?.totalPaidFen;
  return <Modal className="district-drawer" label={`${district.name}案件情况`} onClose={onClose}>
    <div className="drawer-header"><div><div className="eyebrow">DISTRICT INSIGHTS</div><h2>{district.name}<span>案件情况</span></h2><p>{regionPath}</p></div><button className="icon-button" aria-label="关闭案件详情" onClick={onClose}><X size={20} /></button></div>
    <div className="drawer-body">
      <span className="demo-pill"><Sparkles size={12} />{meta.dataset ? (filters.unallocated ? `下级未明确记录 · 按${datasetDateLabel}` : `已发布批次 · 按${datasetDateLabel}`) : '虚拟案件 · 不含真实个人信息'}</span>
      <div className="drawer-summary">
        <div><span>案件数量</span><strong>{number(cases.data?.total)}<small>件</small></strong></div>
        {amountAvailable && <div><span>{meta.dataset ? '理赔金额合计（人民币元）' : '赔付总额'}</span><strong>{amountTotal == null ? '—' : money(amountTotal)}<small>{meta.dataset ? '' : '元'}</small></strong></div>}
      </div>
      <div className="drawer-section-heading"><h3>案件明细</h3><label><select aria-label="详情案件类型" value={drawerType} onChange={e => changeType(e.target.value)}><option value="all">全部类型</option>{meta.claimTypes.map(type => <option key={type}>{type}</option>)}</select></label></div>
      <div className="table-description"><span>{filters.start} 至 {filters.end}</span><span><ArrowDown size={12} />{amountAvailable ? '理赔金额合计降序' : '按日期排序'}</span></div>
      {cases.error ? <Failure message={cases.error} retry={cases.retry} /> : cases.loading ? <div className="list-placeholder" role="status">正在加载案件…</div> : cases.data?.total ? <>
        <div className="claims-table"><table><thead><tr><th>{claimDateLabel(meta.dataset || meta.dataInfo)}</th><th>案件类型</th><th>活动类型</th>{amountAvailable && <th>理赔金额</th>}</tr></thead><tbody>{cases.data.items.map(claim => <tr key={claim.id}><td>{claimDate(claim, meta.dataset || meta.dataInfo)}</td><td><span className="claim-type">{claim.type}</span></td><td>{claim.activityType}</td>{amountAvailable && <td>{claim.paidFen == null ? '—' : money(claim.paidFen, false)}</td>}</tr>)}</tbody></table></div>
        <div className="pagination"><span>共 {number(cases.data.total)} 件</span><div><button className="icon-button" aria-label="上一页案件" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft size={16} /></button><span>{page} / {Math.max(1, Math.ceil(cases.data.total / 8))}</span><button className="icon-button" aria-label="下一页案件" disabled={page * 8 >= cases.data.total} onClick={() => setPage(p => p + 1)}><ChevronRight size={16} /></button></div></div>
      </> : <div className="empty-state"><FileText size={32} /><p>{meta.dataset ? '当前条件下暂无匹配记录' : '当前筛选条件下暂无演示案件'}</p><button className="text-button" onClick={() => changeType('all')}>查看全部类型</button></div>}
      {qweather && district.adcode !== '100000' && <><div className="drawer-section-heading"><h3>所在地区 · 未来 7 天天气</h3></div><p className="weather-scope">天气使用地区代表坐标，不代表整个行政区或局地气象站实况。</p><Forecast cityCode={forecastCode} compact qweather /></>}
      <div className="drawer-disclaimer"><ShieldCheck size={16} />历史理赔金额反映所选时期的案件分布，不代表当地出险概率。{meta.dataset ? `金额口径：${meta.dataset.amountDefinition || '来源金额'}（人民币元）。` : '案件与地图风险情景为虚拟演示数据；天气预报来源见天气卡片。'}</div>
    </div>
    <div className="drawer-footer"><button className="primary-button" onClick={onClose}>返回地图<ArrowRight size={15} /></button></div>
  </Modal>;
}
