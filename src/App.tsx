import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowDown, ArrowRight, Banknote, ChevronLeft, ChevronRight, CloudSun, FileText, FileWarning, Globe2, Languages, Layers, LocateFixed, Lock, MapPin, Maximize, Minus, Plus, RefreshCw, Search, ShieldCheck, ShieldX, SlidersHorizontal, Sparkles, Unlock, X } from 'lucide-react';
import { GlassButton, GlassContent, GlassScene, GlassSurface, GlassSwitch } from '@glass-sdk/liquid-glass';
import type { ClaimPage, Metric, Region, RegionStat, Weather, Warning } from '../shared/types';
import { dateOffset, money, queryString, useApi, type Meta, type Summary } from './api';
import type { MapHandle } from './MapView';
import { WeatherIcon } from './WeatherIcon';
import { RiskCalendar } from './RiskCalendar';
import { activeRisks, riskDurations, riskNames, severity } from '../shared/weather';
import type { WeatherSelection } from './weather-layout';
import { heatAreaColors } from './claims-heat';
import { mapboxHeatAreaColors } from './mapbox-areas';
import type { MapboxLanguage } from './mapbox-language';

const MapView = lazy(() => import('./MapView').then(module => ({ default: module.MapView })));
const MapboxMapView = lazy(() => import('./MapboxMapView').then(module => ({ default: module.MapboxMapView })));
const mapboxTokenConfigured = Boolean(import.meta.env.VITE_MAPBOX_ACCESS_TOKEN?.trim());

const number = (value?: number | null) => value == null ? '—' : value.toLocaleString('zh-CN');
const timestamp = (value?: string) => value ? new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '—';

function SummaryCards({ summary, commercial = false, amountMetric = true, amountUnit = '元', glass = false, city, claimsDetails = false, onClaimDetails }: { summary?: Summary; commercial?: boolean; amountMetric?: boolean; amountUnit?: string; glass?: boolean; city?: Region; claimsDetails?: boolean; onClaimDetails?: () => void }) {
  const showAmounts = amountMetric && summary?.disclosure?.amounts !== 'withheld';
  const countValue = summary?.disclosure?.totalCountSuppressed || summary?.totalCount == null
    ? summary ? '受限' : '—' : number(summary.totalCount);
  const cards = commercial
    ? [
      { label: '报案总量', value: countValue, unit: summary?.disclosure?.totalCountSuppressed ? '' : '件', icon: FileWarning, tone: 'claims' },
      ...(showAmounts ? [{ label: '理赔金额', value: summary?.totalPaidFen == null ? '—' : money(summary.totalPaidFen), unit: amountUnit, icon: Banknote, tone: 'paid' }] : []),
    ]
    : [
      { label: '报案总量', value: summary ? number(summary.totalCount ?? 0) : '—', unit: '件', icon: FileWarning, tone: 'claims' },
      { label: summary?.dataset ? '源表理赔金额' : '理赔金额', value: summary ? money(summary.totalPaidFen ?? 0) : '—', unit: summary?.dataset ? '原表单位' : '元', icon: Banknote, tone: 'paid' },
      { label: '拒赔案件', value: summary?.dataset ? '暂不统计' : summary ? number(summary.totalDeniedCount) : '—', unit: summary?.dataset ? '' : '件', icon: ShieldX, tone: 'denied' },
      { label: '事故概率', value: summary?.accidentRate == null ? '待接入' : summary.accidentRate.toFixed(1), unit: summary?.accidentRate == null ? '分母' : '‰', icon: Activity, tone: 'rate' },
    ] as const;
  const Card = glass ? GlassSurface : 'div';
  return <div className="summary-cards" aria-label="当前范围数据摘要">{cards.map(card => <Card className={`summary-card summary-card-${card.tone}`} key={card.label} {...(glass ? { material: 'clear' as const, radius: 11, refraction: 8, interactive: false } : {})}><card.icon size={17} aria-hidden="true" /><div>{card.tone === 'claims' && claimsDetails && city?.level === 'city' && onClaimDetails ? <div className="summary-card-detail-heading"><span>{card.label}</span><button className="summary-card-detail-button" aria-label={`查看${city.name}报案明细`} title={`查看${city.name}报案明细`} onClick={onClaimDetails}><FileText size={12} /></button></div> : <span>{card.label}</span>}<strong>{card.value}<small>{card.unit}</small></strong></div></Card>)}</div>;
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
  return <>
    {meta.error ? <main><Failure message={meta.error} retry={meta.retry} /></main> : meta.data ? <Workspace meta={meta.data} /> : <div className="initial-loading" role="status"><span className="spinner" />正在准备全国行政区划…</div>}
  </>;
}

function Workspace({ meta }: { meta: Meta }) {
  const [province, setProvince] = useState<Region>();
  const [city, setCity] = useState<Region>();
  const [district, setDistrict] = useState<Region>();
  const [scopeDetails, setScopeDetails] = useState<'all' | 'unallocated'>();
  const commercial = __COMMERCIAL_BUILD__ || meta.mode === 'commercial';
  const features = {
    claimsDetails: commercial ? false : meta.features?.claimsDetails ?? true,
    weather: commercial ? false : meta.features?.weather ?? true,
    amountMetric: meta.features?.amountMetric ?? !commercial,
  };
  const weatherEnabled = !__COMMERCIAL_BUILD__ && features.weather;
  const [metric, setMetric] = useState<Metric>(commercial && !features.amountMetric ? 'count' : 'amount');
  const [type, setType] = useState('all');
  const pilot = !!meta.dataset;
  const amountLabel = pilot ? '源表理赔金额' : commercial ? '理赔金额' : '赔付金额';
  const amountUnit = pilot ? '原表单位，待确认' : commercial && features.amountMetric
    ? `${meta.dataInfo?.amountCurrency || ''} ${meta.dataInfo?.amountUnit || ''}`.trim() : '元';
  const earliestDate = meta.dataset?.earliestDate || meta.dataInfo?.earliestDate;
  const [period, setPeriod] = useState(pilot || commercial ? 'all' : '30');
  const [start, setStart] = useState(earliestDate || dateOffset(meta.latestDate, -29));
  const [end, setEnd] = useState(meta.latestDate);
  const [weatherVisible, setWeatherVisible] = useState(!pilot && weatherEnabled);
  const [heatVisible, setHeatVisible] = useState(true);
  const [weatherDrawerOpen, setWeatherDrawerOpen] = useState(false);
  const [claimsDrawerOpen, setClaimsDrawerOpen] = useState(false);
  const [cityClaimsOpen, setCityClaimsOpen] = useState(false);
  const [tab, setTab] = useState<'claims' | 'weather'>('claims');
  const [search, setSearch] = useState('');
  const [topbarSearchOpen, setTopbarSearchOpen] = useState(false);
  const [mapEngine, setMapEngine] = useState<'svg' | 'mapbox'>(() => new URLSearchParams(window.location.search).get('map') === 'svg' ? 'svg' : 'mapbox');
  const [rotationPaused, setRotationPaused] = useState(false);
  const [mapLanguage, setMapLanguage] = useState<MapboxLanguage>('en');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [listSearch, setListSearch] = useState('');
  const [forecastCity, setForecastCity] = useState('330100');
  const [hoveredCode, setHoveredCode] = useState<string>();
  const [weatherSelection, setWeatherSelection] = useState<WeatherSelection>();
  const rankingList = useRef<HTMLDivElement>(null);
  const rankingItems = useRef(new Map<string, HTMLButtonElement>());
  const map = useRef<MapHandle>(null);
  const mapPanel = useRef<HTMLElement>(null);
  const validDates = !!start && !!end && start <= end;
  const parameters = commercial
    ? { start: earliestDate || start, end: meta.latestDate, type: 'all', province: province?.adcode, city: city?.adcode, metric }
    : { start, end, type, province: province?.adcode, city: city?.adcode, metric };
  const summary = useApi<Summary>(validDates ? `risk/summary?${queryString(parameters)}` : null);
  const weather = useApi<Weather>(weatherEnabled ? 'weather' : null);
  const weatherFill = !__COMMERCIAL_BUILD__ && weatherVisible && !!weather.data && !weather.loading && !weather.error && !weather.data.stale;

  useEffect(() => {
    document.body.classList.toggle('mapbox-preview-active', mapEngine === 'mapbox');
    return () => document.body.classList.remove('mapbox-preview-active');
  }, [mapEngine]);

  useEffect(() => {
    const closePanels = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setFiltersOpen(false);
      setWeatherDrawerOpen(false);
      setClaimsDrawerOpen(false);
      setCityClaimsOpen(false);
    };
    window.addEventListener('keydown', closePanels);
    return () => window.removeEventListener('keydown', closePanels);
  }, []);
  const allRegions = useMemo(() => [...meta.provinces, ...meta.cities, ...meta.districts], [meta]);
  const code = city?.adcode || province?.adcode || '100000';
  const currentName = city?.name || province?.name || '全国';
  const riskDates = weather.data?.riskWindow || [];
  const matchingWarnings = useMemo(() => weatherEnabled ? activeRisks(weather.data?.warnings || [], weather.data?.riskWindow || [], Date.now()).filter(w =>
    (!province || w.provinceCode === province.adcode) && (!city || w.cityCode === city.adcode)
  ) : [], [weather.data, province, city, weatherEnabled]);
  const warningGroups = useMemo(() => [...new Set(matchingWarnings.map(w => w.cityCode))].flatMap(cityCode => {
    const region = allRegions.find(r => r.adcode === cityCode);
    if (!region) return [];
    return [{ title: region.name, region, warnings: matchingWarnings.filter(w => w.cityCode === cityCode) }];
  }), [matchingWarnings, allRegions]);
  function hoverMap(adcode?: string) {
    setHoveredCode(adcode);
    const item = adcode ? rankingItems.current.get(adcode) : undefined;
    const container = rankingList.current;
    if (!item || !container) return;
    const rect = container.getBoundingClientRect(), row = item.getBoundingClientRect();
    if (row.top >= rect.top && row.bottom <= rect.bottom) return;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (rect.top >= 0 && rect.bottom <= window.innerHeight) item.scrollIntoView({ block: 'nearest', behavior });
    else container.scrollTo({ top: container.scrollTop + row.top - rect.top - rect.height / 2 + row.height / 2, behavior });
  }
  function openWeather(selection: WeatherSelection) { if (weatherEnabled) { setDistrict(undefined); setWeatherSelection(selection); } }
  function toggleWeatherDrawer() {
    const opening = !weatherDrawerOpen;
    setWeatherDrawerOpen(opening);
    if (opening) {
      setFiltersOpen(false);
      if (window.matchMedia('(max-width: 760px)').matches) setClaimsDrawerOpen(false);
    }
  }
  function toggleClaimsDrawer() {
    const opening = !claimsDrawerOpen;
    setClaimsDrawerOpen(opening);
    if (opening) {
      setFiltersOpen(false);
      if (window.matchMedia('(max-width: 760px)').matches) setWeatherDrawerOpen(false);
    }
  }
  function toggleFilters() {
    const opening = !filtersOpen;
    setFiltersOpen(opening);
    if (opening) {
      setClaimsDrawerOpen(false);
      setWeatherDrawerOpen(false);
    }
  }
  const regions = summary.data?.regions || [];
  const mapRegions: (Omit<RegionStat, 'count' | 'paidFen'> & { count: number; paidFen: number })[] = regions.map(region => ({ ...region, count: region.suppressed ? 0 : region.count ?? 0, paidFen: region.suppressed ? 0 : region.paidFen ?? 0 }));
  const list = regions.filter(r => r.name.includes(listSearch));
  const directProvince = meta.provinces.find(p => p.adcode === province?.adcode)?.direct;
  const title = city || directProvince ? '区县' : province ? '城市' : '省份';
  const warningCount = weatherEnabled && weather.data ? new Set(matchingWarnings.map(w => w.districtCode)).size : undefined;
  const results = search.trim() ? allRegions.filter(r => r.name.includes(search.trim())).slice(0, 7) : [];

  function selectRegion(region: Region) {
    setForecastCity(region.adcode);
    setSearch(''); setListSearch(''); setFiltersOpen(false); setHoveredCode(undefined); setWeatherSelection(undefined);
    setTopbarSearchOpen(false);
    if (region.level === 'province') { setProvince(region); setCity(undefined); setDistrict(undefined); }
    else if (region.level === 'city') { setProvince(meta.provinces.find(p => p.adcode === region.provinceCode)); setCity(region); setDistrict(undefined); }
    else {
      setProvince(meta.provinces.find(p => p.adcode === region.provinceCode));
      setCity(meta.cities.find(c => c.adcode === region.cityCode)); setDistrict(features.claimsDetails ? region : undefined);
    }
  }
  function goNational() { setHoveredCode(undefined); setProvince(undefined); setCity(undefined); setDistrict(undefined); setListSearch(''); }
  function goProvince() { if (province) setForecastCity(province.adcode); setHoveredCode(undefined); setCity(undefined); setDistrict(undefined); setListSearch(''); }
  function changePeriod(value: string) {
    setPeriod(value);
    if (value !== 'custom') { setEnd(meta.latestDate); setStart(value === 'all' ? earliestDate || meta.latestDate : dateOffset(meta.latestDate, 1 - Number(value))); }
  }
  function refresh() { summary.retry(); weather.retry(); }
  function renderClaimsPanel() {
    return <div className="ranking-panel" role="tabpanel"><div className="ranking-heading"><div><h3>{currentName}{title}排行</h3><p>{currentName}数据 · {type === 'all' ? '全部案件' : type} · {start.replaceAll('-', '.')}—{end.replaceAll('-', '.')}</p></div><span className="count-badge">{regions.length} 个地区</span></div>
      <SummaryCards summary={summary.data} commercial={commercial} amountMetric={features.amountMetric} amountUnit={amountUnit} glass={mapEngine === 'mapbox'} city={city} claimsDetails={features.claimsDetails} onClaimDetails={() => setCityClaimsOpen(true)} />
      {commercial && meta.coverage && <div className="data-coverage" aria-label="商业数据覆盖质量"><p>数据批次 {meta.dataInfo?.version.slice(0, 12)} · 按报案日期 · 覆盖完整数据期间</p><p>纳入统计 {number(meta.coverage.includedCount)} 件 · 可定位 {number(meta.coverage.locatedCount)} 件</p><p>地点待核实 {number(meta.coverage.unknownLocationCount)} 件 · 类型未映射 {number(meta.coverage.unknownTypeCount)} 件</p><p>地域覆盖率 {meta.coverage.locationCoverageRate == null ? '—' : `${(meta.coverage.locationCoverageRate * 100).toFixed(1)}%`} · 待复核记录 {number(meta.coverage.unresolvedIssueRecords)} 件</p><small>低于展示阈值或可能由合计推算的质量指标已隐藏。</small></div>}
      {pilot && <div className="data-coverage" aria-label="理赔数据口径与覆盖"><p>按报案日期 · 原始状态保留 · 金额单位/实付口径待确认</p><p>本级记录 {number(summary.data?.totalCount ?? undefined)} 件 · 金额 {summary.data ? money(summary.data.totalPaidFen ?? 0) : '—'}</p><p>未明确到下一级：{number(summary.data?.unallocatedCount ?? undefined)} 件 · 金额 {summary.data ? money(summary.data.unallocatedPaidFen || 0) : '—'}</p><p>{province || city ? '下级地区仅展示可可靠定位的记录。' : '地点未明确的记录不计入地图颜色，也不能确认是否境内。'}</p>{features.claimsDetails && <div className="coverage-actions"><button className="text-button" onClick={() => setScopeDetails('all')}>查看本级脱敏明细</button><button className="text-button" onClick={() => setScopeDetails('unallocated')}>查看下级未明确记录</button></div>}</div>}
      <label className="list-search"><Search size={14} /><input aria-label="筛选当前地区列表" placeholder={`查找${title}`} value={listSearch} onChange={e => setListSearch(e.target.value)} /></label>
      <div className="ranking-columns"><span>地区 / 案件数量</span><span>{metric === 'amount' ? `${amountLabel}（${amountUnit}）` : '案件数量（件）'}</span></div>
      <div className="ranking-list" ref={rankingList} aria-busy={summary.loading}>{summary.loading ? <div className="list-placeholder">正在更新统计…</div> : summary.error ? <Failure message={summary.error} retry={summary.retry} /> : list.length ? list.map((r, index) => {
        const suppressed = !!r.suppressed || r.count == null;
        const displayedCount = suppressed ? '受限' : number(r.count ?? 0);
        const displayedValue = metric === 'amount' ? (r.paidFen == null || r.suppressed ? '受限' : money(r.paidFen)) : displayedCount;
        const countLabel = suppressed ? '样本量受限' : commercial ? '案件数符合展示规则' : r.count ? `${number(r.count)} 件案件` : pilot ? '暂无可定位记录' : '暂无演示案件';
        const barValue = metric === 'amount' ? r.paidFen ?? 0 : r.count ?? 0;
        return <button key={r.adcode} disabled={commercial} className={`ranking-item ${hoveredCode === r.adcode ? 'is-active' : ''}`} data-region-code={r.adcode} ref={node => { if (node) rankingItems.current.set(r.adcode, node); else rankingItems.current.delete(r.adcode); }} onMouseEnter={() => setHoveredCode(r.adcode)} onMouseLeave={() => setHoveredCode(undefined)} onFocus={() => setHoveredCode(r.adcode)} onBlur={() => setHoveredCode(undefined)} onClick={() => { if (!commercial && map.current) map.current.focus(r as RegionStat); else if (!commercial) selectRegion(r); }} aria-label={`查看${r.name}`}><span className={`rank-number ${index < 3 ? 'top' : ''}`}>{String(index + 1).padStart(2, '0')}</span><div className="rank-main"><div><strong>{r.name}</strong><b>{displayedValue}</b></div><div className="rank-sub"><span>{countLabel}</span>{!commercial && <ChevronRight size={13} />}</div><div className="rank-track"><i style={{ width: `${Math.max(0, barValue / topValue * 100)}%` }} /></div></div></button>;
      }) : <div className="empty-state"><MapPin size={28} /><p>{listSearch ? '未找到匹配地区' : '暂无下一级区划数据'}</p><small>可使用面包屑返回上一级。</small></div>}</div>
      <div className="ranking-note"><ShieldCheck size={15} /><span>{pilot ? `来源：真实导入批次；更新于 ${timestamp(meta.dataset?.importedAt)}。` : commercial ? '仅展示地区汇总；历史分布不代表出险概率。' : '已按区县聚合，案件明细全部为虚拟数据。'}</span></div>
    </div>;
  }

  function renderWeatherPanel() {
    return <div className="weather-panel" role="tabpanel"><div className="ranking-heading"><div><h3>{currentName}七天天气风险</h3><p>区县点位计数 · 虚拟天气情景</p></div><span className="live-dot" /></div>{weather.error ? <Failure message={weather.error} retry={weather.retry} /> : weather.loading ? <p>正在加载天气…</p> : <><div className="warning-list">{warningGroups.length ? warningGroups.map(group => <WarningCard key={group.region.adcode} warning={[...group.warnings].sort((a, b) => severity[b.level] - severity[a.level])[0]} onSelect={() => openWeather(group)} />) : <div className="empty-state"><CloudSun size={30} /><p>当前区域暂无演示预警</p><small>不代表实际天气安全，请以官方信息为准。</small></div>}</div><p className="weather-source">{weather.data?.source}<br />发布于 {timestamp(weather.data?.issuedAt)}{weather.data?.stale && <strong> · 数据已过期</strong>}</p></>}</div>;
  }

  const topValue = Math.max(1, ...mapRegions.map(r => Number(metric === 'amount' ? r.paidFen : r.count)));
  const max = Math.max(0, ...mapRegions.map(r => Number(metric === 'amount' ? r.paidFen : r.count)));

  function renderMapStage(includeLegacyFilters: boolean) {
    return <div className="map-stage">
      {includeLegacyFilters && filtersOpen && !commercial && <section className="map-filter-popover" id="map-filters" aria-label="理赔筛选" onKeyDown={e => { if (e.key === 'Escape') setFiltersOpen(false); }}>
        <div className="filter-popover-heading"><strong>筛选与搜索</strong><button className="icon-button" aria-label="关闭筛选与搜索" onClick={() => setFiltersOpen(false)}><X size={16} /></button></div>
        <label>{pilot ? '报案日期范围' : '统计周期'}<select aria-label="统计周期" value={period} onChange={e => changePeriod(e.target.value)}><option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option>{pilot && <option value="all">全部导入期间</option>}<option value="custom">自定义</option></select></label>
        <span className="range-label">{start.replaceAll('-', '.')} — {end.replaceAll('-', '.')}</span>
        {period === 'custom' && <div className="date-inputs"><input type="date" aria-label="开始日期" value={start} onChange={e => setStart(e.target.value)} /><span>至</span><input type="date" aria-label="结束日期" value={end} onChange={e => setEnd(e.target.value)} /></div>}
        <label>案件类型<select aria-label="案件类型" value={type} onChange={e => setType(e.target.value)}><option value="all">全部类型</option>{meta.claimTypes.map(t => <option key={t}>{t}</option>)}</select></label>
        <button className="text-button filter-reset" onClick={() => { changePeriod(pilot ? 'all' : '30'); setType('all'); }}>重置</button>
        {!validDates && <p className="inline-error" role="alert">请选择有效日期，开始日期不能晚于结束日期。</p>}
      </section>}
      {summary.error ? <Failure message={summary.error} retry={summary.retry} /> : <Suspense fallback={<div className="map-status"><span className="spinner" />正在加载地图…</div>}>
        {mapEngine === 'mapbox'
          ? mapboxTokenConfigured
            ? <MapboxMapView ref={map} code={code} regions={mapRegions} allRegions={allRegions} warnings={weatherEnabled ? matchingWarnings : []} metric={metric} heatVisible={heatVisible} weatherVisible={weatherFill} hoveredCode={hoveredCode} canNavigate={!commercial} commercial={commercial} language={mapLanguage} rotationPaused={rotationPaused} onSelect={region => { if (!commercial) selectRegion(region); }} onHover={hoverMap} busy={summary.loading || !validDates} />
            : <div className="map-container mapbox-container mapbox-placeholder" role="alert"><div className="mapbox-setup-message"><strong>Mapbox 地球视图需要访问令牌</strong><span>在 .env.local 设置 VITE_MAPBOX_ACCESS_TOKEN 后重启服务</span></div></div>
          : <MapView ref={map} code={code} regions={mapRegions} metric={metric} warnings={weatherEnabled ? matchingWarnings : []} allRegions={allRegions} heatVisible={heatVisible} weatherVisible={weatherFill} hoveredCode={hoveredCode} canNavigate={!commercial} commercial={commercial} onHover={hoverMap} onWeatherSelect={weatherEnabled ? openWeather : () => {}} busy={summary.loading || !validDates} onSelect={region => { if (!commercial) selectRegion(region); }} />}
      </Suspense>}
      <div className="map-controls"><button aria-label="放大地图" title="放大" onClick={() => map.current?.zoom(1.3)}><Plus size={18} /></button><button aria-label="缩小地图" title="缩小" onClick={() => map.current?.zoom(1 / 1.3)}><Minus size={18} /></button><button aria-label="重置地图视角" title="重置视角" onClick={() => map.current?.reset()}><LocateFixed size={18} /></button>{mapEngine === 'mapbox' && <button aria-label={rotationPaused ? '恢复地球旋转' : '暂停地球旋转'} title={rotationPaused ? '恢复地球旋转' : '暂停地球旋转'} aria-pressed={rotationPaused} onClick={() => setRotationPaused(paused => !paused)}>{rotationPaused ? <Lock size={17} /> : <Unlock size={17} />}</button>}<button aria-label="全屏地图" title="全屏地图" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void mapPanel.current?.requestFullscreen().catch(() => {}); }}><Maximize size={16} /></button></div>
    </div>;
  }

  function renderMapLegend() {
    if (weatherFill) return null;
    return <div className="heat-legend"><div><span>理赔热力 · {metric === 'amount' ? amountLabel : '案件数量'}</span><small>{heatVisible ? (pilot ? '按已知地域聚合 · 相对分布' : '区县聚合 · 分位数着色') : '图层已关闭'}</small></div><div className="legend-scale heat-scale">{(mapEngine === 'mapbox' ? mapboxHeatAreaColors : heatAreaColors).map(color => <span key={color} style={{ backgroundColor: color }} />)}</div><div className="legend-values"><span>极低</span><span>低</span><span>中</span><span>高</span><span>极高 · {metric === 'amount' ? `${pilot ? '' : commercial ? `${meta.dataInfo?.amountCurrency || ''} ` : '¥'}${money(max)}` : `${max}件`}</span></div><p><i />{commercial ? '历史理赔分布不代表地区出险概率' : pilot ? '暂无记录不代表零风险；低层级数据可能不完整' : '暂无演示案件不代表实际零风险'}</p>{weatherEnabled && weatherVisible && <p role="status">{weather.error ? '天气暂不可用' : weather.data?.stale ? '天气数据已过期' : '正在加载天气'} · 暂未显示天气底色</p>}</div>;
  }

  const mapboxSearch = <div className={`map-nav-search${topbarSearchOpen ? ' is-open' : ''}`}>
    {topbarSearchOpen
      ? <><Search size={16} aria-hidden="true" /><input autoFocus aria-label="搜索省市区县" placeholder="搜索省、市、区县" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); setTopbarSearchOpen(false); } }} /><GlassButton className="map-nav-icon" size="icon" material="clear" radius={11} aria-label="关闭搜索" title="关闭搜索" onClick={() => { setSearch(''); setTopbarSearchOpen(false); }}><X size={15} /></GlassButton>
        {search.trim() && <GlassSurface className="search-results map-nav-search-results" material="clear" appearance="light" radius={14} refraction={16} motion="reduced" interactive={false}>{results.length ? results.map(r => <button key={r.adcode} onClick={() => selectRegion(r)}><MapPin size={14} /><span>{r.name}<small>{meta.provinces.find(p => p.adcode === r.provinceCode)?.name} · {r.level === 'district' ? '区县' : r.level === 'city' ? '城市' : '省级'}</small></span><ChevronRight size={14} /></button>) : <p>未找到匹配地区</p>}</GlassSurface>}
      </>
      : <GlassButton className="map-nav-icon" size="icon" material="clear" radius={11} aria-label="搜索目的地" title="搜索目的地" onClick={() => setTopbarSearchOpen(true)}><Search size={17} /></GlassButton>}
  </div>;

  const filterControls = !commercial && <div className="mapbox-filter-controls">
    <label>{pilot ? '报案日期范围' : '统计周期'}<select aria-label="统计周期" value={period} onChange={e => changePeriod(e.target.value)}><option value="7">近 7 天</option><option value="30">近 30 天</option><option value="90">近 90 天</option>{pilot && <option value="all">全部导入期间</option>}<option value="custom">自定义</option></select></label>
    <span className="range-label">{start.replaceAll('-', '.')} — {end.replaceAll('-', '.')}</span>
    {period === 'custom' && <div className="date-inputs"><input type="date" aria-label="开始日期" value={start} onChange={e => setStart(e.target.value)} /><span>至</span><input type="date" aria-label="结束日期" value={end} onChange={e => setEnd(e.target.value)} /></div>}
    <label>案件类型<select aria-label="案件类型" value={type} onChange={e => setType(e.target.value)}><option value="all">全部类型</option>{meta.claimTypes.map(t => <option key={t}>{t}</option>)}</select></label>
    <GlassButton className="text-button filter-reset" material="clear" radius={9} onClick={() => { changePeriod(pilot ? 'all' : '30'); setType('all'); }}>重置筛选</GlassButton>
    {!validDates && <p className="inline-error" role="alert">请选择有效日期，开始日期不能晚于结束日期。</p>}
  </div>;

  const mapboxLayout = mapEngine === 'mapbox';
  return <main className={`map-workspace${pilot ? ' pilot-workspace' : ''}${mapboxLayout ? ' mapbox-workspace-active' : ''}${topbarSearchOpen ? ' map-search-open' : ''}`} data-weather-open={weatherDrawerOpen} data-claims-open={claimsDrawerOpen} data-controls-open={filtersOpen}>
    {mapboxLayout ? <section className="map-panel panel mapbox-preview-panel" ref={mapPanel}>
      <GlassScene className="mapbox-glass-scene" material="clear" appearance="light" motion="full" maxSurfaces={32}>
        <GlassContent className="mapbox-glass-content">{renderMapStage(false)}</GlassContent>
        <header className="mapbox-topbar">
          <div className="mapbox-brand"><span className="mapbox-brand-image"><img src="/brand/baoyou-logo-ai-transparent.png" alt="保游网" /></span><span className="mapbox-brand-name" aria-hidden="true">保游网</span><span className="mapbox-brand-divider" aria-hidden="true" /><h1>旅行风险地图</h1></div>
          <div className="mapbox-hierarchy">{(province || city) && <Breadcrumbs province={province} city={city} onNational={goNational} onProvince={goProvince} />}</div>
          <nav className="mapbox-top-nav" aria-label="地图导航">
            {mapboxSearch}
            <GlassButton className="mapbox-top-action" material="clear" radius={11} aria-label={mapLanguage === 'zh-Hans' ? '切换地图为英文' : '切换地图为中文'} title={mapLanguage === 'zh-Hans' ? '切换地图为英文' : '切换地图为中文'} aria-pressed={mapLanguage === 'zh-Hans'} onClick={() => setMapLanguage(language => language === 'zh-Hans' ? 'en' : 'zh-Hans')}><Languages size={16} /><span>{mapLanguage === 'zh-Hans' ? 'English' : '中文'}</span></GlassButton>
            {weatherEnabled && <GlassButton className={`mapbox-top-action${weatherDrawerOpen ? ' is-active' : ''}`} material="clear" radius={11} aria-label="天气 API" title="天气 API" aria-pressed={weatherDrawerOpen} onClick={toggleWeatherDrawer}><CloudSun size={16} /><span>天气</span>{warningCount !== undefined && <small>{warningCount}</small>}</GlassButton>}
            <GlassButton className={`mapbox-top-action${claimsDrawerOpen ? ' is-active' : ''}`} material="clear" radius={11} aria-label="理赔数据" title="理赔数据" aria-pressed={claimsDrawerOpen} onClick={toggleClaimsDrawer}><FileText size={16} /><span>理赔</span></GlassButton>
            <GlassButton className={`mapbox-top-action mapbox-control-trigger${filtersOpen ? ' is-active' : ''}`} material="clear" radius={11} aria-label="地图控制" title="地图控制" aria-expanded={filtersOpen} aria-controls="mapbox-controls-popover" onClick={toggleFilters}><SlidersHorizontal size={16} /><span>控制</span>{(type !== 'all' || period !== (pilot ? 'all' : '30')) && <i />}</GlassButton>
          </nav>
        </header>

        <GlassSurface id="mapbox-controls-popover" className="mapbox-controls-popover" role="region" aria-label="地图控制" material="clear" appearance="light" radius={20} refraction={24} interactive={false} data-open={filtersOpen} aria-hidden={!filtersOpen} inert={!filtersOpen}>
          <div className="mapbox-popover-heading"><div><span>MAP CONTROLS</span><h2><SlidersHorizontal size={16} />图层与筛选</h2></div><GlassButton className="icon-button" size="icon-sm" material="clear" radius={10} aria-label="关闭地图控制" onClick={() => setFiltersOpen(false)}><X size={17} /></GlassButton></div>
          <div className="mapbox-layer-controls">
            <div className="mapbox-layer-control"><span><Layers size={16} /><span><strong>理赔热力</strong><small>按地区显示历史案件分布</small></span></span><GlassSwitch appearance="light" tint="#338bd4" checked={heatVisible && !weatherFill} aria-label="显示理赔热力图层" onCheckedChange={checked => { setHeatVisible(checked); if (checked) setWeatherVisible(false); }} /></div>
            {weatherEnabled && <div className="mapbox-layer-control"><span><CloudSun size={16} /><span><strong>天气预警</strong><small>显示未来 7 天风险区域</small></span></span><GlassSwitch appearance="light" tint="#28b7aa" checked={weatherVisible} aria-label="显示天气预警图层" onCheckedChange={checked => { setWeatherVisible(checked); setHeatVisible(!checked); }} /></div>}
          </div>
          {features.amountMetric && <div className="mapbox-metric-control"><span>热力指标</span><div className="segmented" aria-label="热力指标"><GlassButton material="clear" radius={9} className={metric === 'amount' ? 'active' : ''} aria-pressed={metric === 'amount'} onClick={() => setMetric('amount')}>{amountLabel}</GlassButton><GlassButton material="clear" radius={9} className={metric === 'count' ? 'active' : ''} aria-pressed={metric === 'count'} onClick={() => setMetric('count')}>案件数量</GlassButton></div></div>}
          {filterControls}
          <GlassButton className="mapbox-engine-switch" material="clear" radius={10} onClick={() => setMapEngine('svg')}><Globe2 size={15} />切换到基础地图</GlassButton>
        </GlassSurface>

        {weatherEnabled && <GlassSurface className="mapbox-data-drawer mapbox-weather-drawer" material="clear" appearance="light" radius={20} refraction={36} motion="reduced" interactive={false} data-open={weatherDrawerOpen} aria-hidden={!weatherDrawerOpen} inert={!weatherDrawerOpen}>
          <div className="mapbox-drawer-header"><div><span>WEATHER OUTLOOK</span><h2><CloudSun size={17} />天气 API</h2></div><span className="mapbox-drawer-count">{warningCount === undefined ? '加载中' : `${warningCount} 项预警`}</span><GlassButton className="icon-button" size="icon-sm" material="clear" radius={10} aria-label="关闭天气面板" onClick={() => setWeatherDrawerOpen(false)}><X size={18} /></GlassButton></div>
          <div className="mapbox-drawer-body mapbox-weather-body">{renderWeatherPanel()}<section className="mapbox-forecast-block"><div className="mapbox-forecast-heading"><div><h3>未来 7 天</h3><p>目的地天气预报</p></div><label><MapPin size={14} /><select aria-label="预报地区" value={forecastCity} onChange={e => setForecastCity(e.target.value)}>{allRegions.map(region => <option key={region.adcode} value={region.adcode}>{region.name}</option>)}</select></label></div><Forecast cityCode={forecastCity} compact glass /></section></div>
        </GlassSurface>}

        <GlassSurface className="mapbox-data-drawer mapbox-claims-drawer" material="clear" appearance="light" radius={20} refraction={36} motion="reduced" interactive={false} data-open={claimsDrawerOpen} aria-hidden={!claimsDrawerOpen} inert={!claimsDrawerOpen}>
          <div className="mapbox-drawer-header"><div><span>CLAIMS INSIGHTS</span><h2><FileText size={16} />理赔数据</h2></div><span className="mapbox-drawer-count">{regions.length} 个地区</span><GlassButton className="icon-button" size="icon-sm" material="clear" radius={10} aria-label="关闭理赔面板" onClick={() => setClaimsDrawerOpen(false)}><X size={18} /></GlassButton></div>
          <div className="mapbox-drawer-body mapbox-claims-body">{renderClaimsPanel()}</div>
        </GlassSurface>
      </GlassScene>
    </section> : <div className="workspace-grid">
      <section className="map-panel panel" ref={mapPanel}>
        <div className="panel-heading">
          <div className="map-title"><img className="map-brand-logo" src="/brand/baoyou-logo-ai.png" alt="保游网" /><div><h2>旅行风险地图</h2><p>{commercial ? '按地区汇总查看历史理赔分布' : '了解目的地理赔与天气信息，从容规划每一程'}</p></div></div>
          <div className="map-heading-context"><Breadcrumbs province={province} city={city} onNational={goNational} onProvince={goProvince} /><div className="segmented map-engine-toggle"><button aria-label="切换到 Mapbox 全球地球" title="切换到 Mapbox 全球地球" onClick={() => setMapEngine('mapbox')}>Mapbox 全球地球</button></div></div>
          <div className="map-heading-actions">
            <div className={`map-nav-search${topbarSearchOpen ? ' is-open' : ''}`}>{topbarSearchOpen ? <><Search size={16} aria-hidden="true" /><input autoFocus aria-label="搜索省市区县" placeholder="搜索省、市、区县" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setSearch(''); setTopbarSearchOpen(false); } }} /><button className="map-nav-icon" aria-label="关闭搜索" title="关闭搜索" onClick={() => { setSearch(''); setTopbarSearchOpen(false); }}><X size={15} /></button>{search.trim() && <div className="search-results map-nav-search-results">{results.length ? results.map(r => <button key={r.adcode} onClick={() => selectRegion(r)}><MapPin size={14} /><span>{r.name}<small>{meta.provinces.find(p => p.adcode === r.provinceCode)?.name} · {r.level === 'district' ? '区县' : r.level === 'city' ? '城市' : '省级'}</small></span><ChevronRight size={14} /></button>) : <p>未找到匹配地区</p>}</div>}</> : <button className="map-nav-icon" aria-label="搜索目的地" title="搜索目的地" onClick={() => setTopbarSearchOpen(true)}><Search size={17} /></button>}</div>
            {!commercial && <button className={`map-filter-button ${filtersOpen ? 'active' : ''}`} aria-label="筛选与搜索" aria-expanded={filtersOpen} aria-controls="map-filters" onClick={toggleFilters}><SlidersHorizontal size={16} /><span>筛选与搜索</span></button>}
            {features.amountMetric && <div className="segmented" aria-label="热力指标"><button className={metric === 'amount' ? 'active' : ''} aria-pressed={metric === 'amount'} onClick={() => setMetric('amount')}>{amountLabel}</button><button className={metric === 'count' ? 'active' : ''} aria-pressed={metric === 'count'} onClick={() => setMetric('count')}>案件数量</button></div>}
            <label className="layer-toggle"><Layers size={15} />理赔热力<input type="checkbox" aria-label="显示理赔热力图层" checked={heatVisible && !weatherFill} onChange={e => { setHeatVisible(e.target.checked); if (e.target.checked) setWeatherVisible(false); }} /><span className="switch" /></label>
            {weatherEnabled && <label className="layer-toggle"><CloudSun size={15} />天气预警<input type="checkbox" aria-label="显示天气预警图层" checked={weatherVisible} onChange={e => { setWeatherVisible(e.target.checked); setHeatVisible(!e.target.checked); }} /><span className="switch" /></label>}
          </div>
        </div>
        {renderMapStage(true)}{renderMapLegend()}
      </section>
      <aside className="side-panel panel"><div className="side-tabs" role="tablist" aria-label="区域信息"><button role="tab" aria-selected={tab === 'claims'} className={tab === 'claims' ? 'active' : ''} onClick={() => setTab('claims')}><FileText size={16} />理赔排行</button>{weatherEnabled && <button role="tab" aria-selected={tab === 'weather'} className={tab === 'weather' ? 'active' : ''} onClick={() => { setTab('weather'); setWeatherVisible(true); setHeatVisible(false); }}><CloudSun size={17} />天气预警{warningCount !== undefined && <span>{warningCount}</span>}</button>}</div>{tab === 'claims' ? renderClaimsPanel() : weatherEnabled ? renderWeatherPanel() : null}</aside>
    </div>}

    {!mapboxLayout && weatherEnabled && <section className="forecast-panel panel"><div className="forecast-heading"><div><h2><CloudSun size={20} />未来 7 天天气</h2><p>目的地天气，出发前多看一眼</p></div><label className="forecast-location"><MapPin size={15} /><select aria-label="预报地区" value={forecastCity} onChange={e => setForecastCity(e.target.value)}>{allRegions.map(c => <option key={c.adcode} value={c.adcode}>{c.name}</option>)}</select></label></div><Forecast cityCode={forecastCity} /></section>}
    {!mapboxLayout && <footer className="page-footer"><span>© 保游网 · 旅行风险地图</span><span>{commercial ? '旅行理赔历史分布；历史案件数量不代表地区出险概率。' : pilot ? '真实理赔仅用于本机验证；天气仍为虚拟情景，历史总量不代表出险率。' : '虚拟数据仅供产品演示，不作为出行决策依据'} <button className="text-button" onClick={refresh}><RefreshCw size={12} />刷新</button></span></footer>}

    {weatherEnabled && weatherSelection && <WeatherDrawer selection={weatherSelection} dates={riskDates} source={weather.data?.source} issuedAt={weather.data?.issuedAt} onClose={() => setWeatherSelection(undefined)} onFocus={() => { setWeatherSelection(undefined); map.current?.focus(weatherSelection.region); }} />}
    {features.claimsDetails && scopeDetails && <DistrictDrawer district={city || province || { adcode: '100000', name: '全国', provinceCode: '', parentCode: '', level: 'province', center: [0, 0] }} meta={meta} filters={{ start, end, type, ...(scopeDetails === 'unallocated' ? { unallocated: '1' as const } : {}) }} onType={setType} onClose={() => setScopeDetails(undefined)} />}
    {features.claimsDetails && district && <DistrictDrawer key={district.adcode} district={district} meta={meta} filters={{ start, end, type }} onType={setType} onClose={() => setDistrict(undefined)} />}
    {features.claimsDetails && city && cityClaimsOpen && <CityClaimsDialog key={city.adcode} city={city} meta={meta} filters={{ start, end, type }} onClose={() => setCityClaimsOpen(false)} />}
  </main>;
}

function WeatherDrawer({ selection, dates, source, issuedAt, onClose, onFocus }: { selection: WeatherSelection; dates: string[]; source?: string; issuedAt?: string; onClose: () => void; onFocus: () => void }) {
  const durations = riskDurations(selection.warnings, dates);
  const districts = [...new Set(selection.warnings.map(w => w.districtName))];
  const highest = [...selection.warnings].sort((a, b) => severity[b.level] - severity[a.level])[0];
  return <Modal className="district-drawer weather-drawer" label={`${selection.title}未来7天天气风险`} onClose={onClose}>
    <div className="drawer-header"><div><div className="eyebrow">7-DAY WEATHER OUTLOOK</div><h2>{selection.title}<span>天气趋势</span></h2><p>{dates[0]} — {dates.at(-1)}</p></div><button className="icon-button" aria-label="关闭天气详情" onClick={onClose}><X size={20} /></button></div>
    <div className="drawer-body"><span className="demo-pill"><Sparkles size={12} />虚拟天气情景 · 非官方预警</span>
      <div className="weather-summary"><div><small>所选点位最高等级</small><strong className={`severity-${highest.level}`}>{highest.level} · {riskNames[highest.kind]}</strong></div><div><small>涉及模拟区县</small><strong>{districts.length}<span> 个</span></strong></div></div>
      <div className="drawer-section-heading"><h3>未来 7 天风险日历</h3></div><RiskCalendar warnings={selection.warnings} dates={dates} />
      <p className="weather-scope">每日展示最高等级；同日多种天气合并标注。“暂无”仅表示没有模拟情景。</p>
      <div className="drawer-section-heading"><h3>持续天数与出行建议</h3></div>
      <div className="risk-trends">{durations.map(risk => <article key={risk.kind}><header><WeatherIcon kind={risk.kind} size={22} /><h4>{riskNames[risk.kind]}</h4><span>涉及 <b>{risk.days}</b> 天 · 最长连续 <b>{risk.consecutive}</b> 天</span></header><p>{risk.advice}</p></article>)}</div>
      <p className="weather-scope">同一天多个区县出现同类天气只计 1 天；以上建议仅用于演示。</p>
      <div className="drawer-section-heading"><h3>本组模拟点位</h3></div><div className="risk-locations">{districts.map(name => <span key={name}><MapPin size={12} />{name}</span>)}</div>
      <p className="weather-source">{source} · 更新于 {timestamp(issuedAt)}<br />点位使用区县中心坐标，并非真实气象站。</p>
      <div className="drawer-disclaimer"><ShieldCheck size={16} />未来七天为虚拟灾害天气情景，不表示官方已发布未来七天预警。实际出行请核实官方预报、临近预警与交通公告。</div>
    </div><div className="drawer-footer"><button className="primary-button" onClick={onFocus}>定位到该区域<ArrowRight size={15} /></button></div>
  </Modal>;
}
function WarningCard({ warning: w, onSelect }: { warning: Warning; onSelect: () => void }) {
  return <button className="warning-card" onClick={onSelect}><div className={`warning-icon level-${w.level}`}><WeatherIcon kind={w.kind} size={24} /></div><div><strong>{w.cityName}<span className={`warning-level level-${w.level}`}>{w.level}</span></strong><h4>{w.title}</h4><p>{w.description}</p><small>有效至 {timestamp(w.expiresAt)}</small></div><ChevronRight size={14} /></button>;
}
function Forecast({ cityCode, compact = false, glass = false }: { cityCode: string; compact?: boolean; glass?: boolean }) {
  const forecast = useApi<Weather>(`weather?city=${cityCode}`);
  if (forecast.error) return <Failure message={forecast.error} retry={forecast.retry} />;
  if (!forecast.data) return <div className="forecast-loading" role="status">正在加载目的地天气…</div>;
  const Days = glass ? GlassSurface : 'div';
  return <><Days className={`forecast-days ${compact ? 'compact' : ''}`} {...(glass ? { material: 'clear' as const, radius: 12, refraction: 8, interactive: false } : {})}>{forecast.data.days.map((day, i) => <div className={`forecast-day ${i === 0 ? 'today' : ''}`} key={day.date}><div>{i === 0 ? '今天' : new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'Asia/Shanghai' }).format(new Date(`${day.date}T12:00:00+08:00`))}<small>{day.date.slice(5).replace('-', '/')}</small></div><WeatherIcon kind={day.icon} size={compact ? 23 : 30} /><span>{day.condition}</span><strong>{day.min}° <span>/</span> {day.max}°</strong><small>{day.wind}</small></div>)}</Days><p className="forecast-source">{forecast.data.source} · 更新于 {timestamp(forecast.data.issuedAt)}{forecast.data.stale && <strong> · 天气数据已过期，请稍后刷新</strong>}</p></>;
}

function Modal({ children, onClose, className, label }: { children: React.ReactNode; onClose: () => void; className: string; label: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current!; d.showModal(); const previous = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { d.close(); document.body.style.overflow = previous; }; }, []);
  return <dialog className={className} ref={dialog} aria-label={label} onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === e.currentTarget) { const rect = e.currentTarget.getBoundingClientRect(); if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) onClose(); } }}>{children}</dialog>;
}
function CityClaimsDialog({ city, meta, filters, onClose }: { city: Region; meta: Meta; filters: { start: string; end: string; type: string }; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const cases = useApi<ClaimPage>(`risk/claims?${queryString({ ...filters, city: city.adcode, page, pageSize: 8 })}`);
  const provinceName = meta.provinces.find(province => province.adcode === city.provinceCode)?.name;
  return <Modal className="city-claims-dialog" label={`${city.name}报案明细`} onClose={onClose}>
    <div className="city-claims-header"><div><div className="eyebrow">CLAIM DETAILS</div><h2>{city.name}<span>报案明细</span></h2><p>{[provinceName, city.name].filter(Boolean).join(' / ')}</p></div><button className="icon-button" aria-label={`关闭${city.name}报案明细`} onClick={onClose}><X size={20} /></button></div>
    <div className="city-claims-body"><div className="city-claims-scope"><span>统计范围</span><strong>{filters.start} 至 {filters.end}</strong><span>案件类型</span><strong>{filters.type === 'all' ? '全部类型' : filters.type}</strong></div>
      <div className="drawer-section-heading"><h3>案件明细</h3>{cases.data && <span className="count-badge">共 {number(cases.data.total)} 件</span>}</div>
      <div className="table-description"><span>{meta.dataset ? '按报案日期' : '按出险日期'}</span><span><ArrowDown size={12} />{meta.dataset ? '源表金额降序' : '赔付金额降序'}</span></div>
      {cases.error ? <Failure message={cases.error} retry={cases.retry} /> : cases.loading ? <div className="list-placeholder" role="status">正在加载案件明细…</div> : cases.data?.total ? <><div className="claims-table"><table><thead><tr><th>{meta.dataset ? '脱敏编号 / 报案日期' : '演示案件编号 / 出险日期'}</th><th>案件类型</th><th>{meta.dataset ? '源表理赔金额（单位待确认）' : '赔付金额（元）'}</th></tr></thead><tbody>{cases.data.items.map(claim => <tr key={claim.id}><td><strong>{claim.id}</strong><small>{meta.dataset ? claim.reportedOn : claim.occurredOn}</small></td><td><span className="claim-type">{claim.type}</span></td><td>{money(claim.paidFen, false)}</td></tr>)}</tbody></table></div><div className="pagination"><span>共 {number(cases.data.total)} 件</span><div><button className="icon-button" aria-label="上一页案件" disabled={page <= 1} onClick={() => setPage(value => value - 1)}><ChevronLeft size={16} /></button><span>{page} / {Math.max(1, Math.ceil(cases.data.total / 8))}</span><button className="icon-button" aria-label="下一页案件" disabled={page * 8 >= cases.data.total} onClick={() => setPage(value => value + 1)}><ChevronRight size={16} /></button></div></div></> : <div className="empty-state"><FileText size={32} /><p>当前条件下暂无匹配记录</p></div>}
    </div>
  </Modal>;
}
function DistrictDrawer({ district, meta, filters, onType, onClose }: { district: Region; meta: Meta; filters: { start: string; end: string; type: string; unallocated?: '1' }; onType: (type: string) => void; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [drawerType, setDrawerType] = useState(filters.type);
  const effectivePage = drawerType === filters.type ? page : 1;
  const forecastCode = district.level === 'city' ? district.adcode : district.cityCode || district.provinceCode;
  const regionPath = [...new Set([meta.provinces.find(p => p.adcode === district.provinceCode)?.name, meta.cities.find(c => c.adcode === district.cityCode)?.name, district.name].filter(Boolean))].join(' / ');
  const cases = useApi<ClaimPage>(`risk/claims?${queryString({ ...filters, ...(district.adcode === '100000' ? {} : district.level === 'province' ? { province: district.adcode } : district.level === 'city' ? { city: district.adcode } : { district: district.adcode }), page: effectivePage, pageSize: 8 })}`);
  function changeType(value: string) { setPage(1); setDrawerType(value); onType(value); }
  return <Modal className="district-drawer" label={`${district.name}案件情况`} onClose={onClose}><div className="drawer-header"><div><div className="eyebrow">DISTRICT INSIGHTS</div><h2>{district.name}<span>案件情况</span></h2><p>{regionPath}</p></div><button className="icon-button" aria-label="关闭案件详情" onClick={onClose}><X size={20} /></button></div><div className="drawer-body"><span className="demo-pill"><Sparkles size={12} />{meta.dataset ? (filters.unallocated ? '下级未明确记录 · 按报案日期' : '脱敏案件 · 按报案日期') : '虚拟案件 · 不含真实个人信息'}</span><div className="drawer-summary"><div><span>案件数量</span><strong>{number(cases.data?.total)}<small>件</small></strong></div><div><span>{meta.dataset ? '源表金额合计（单位待确认）' : '赔付总额'}</span><strong>{cases.data ? money(cases.data.totalPaidFen) : '—'}<small>{meta.dataset ? '原表单位' : '元'}</small></strong></div></div><div className="drawer-section-heading"><h3>案件明细</h3><label><select aria-label="详情案件类型" value={filters.type} onChange={e => changeType(e.target.value)}><option value="all">全部类型</option>{meta.claimTypes.map(type => <option key={type}>{type}</option>)}</select></label></div><div className="table-description"><span>{filters.start} 至 {filters.end}</span><span><ArrowDown size={12} />{meta.dataset ? '源表金额降序' : '赔付金额降序'}</span></div>{cases.error ? <Failure message={cases.error} retry={cases.retry} /> : cases.loading ? <div className="list-placeholder" role="status">正在加载案件…</div> : cases.data?.total ? <><div className="claims-table"><table><thead><tr><th>{meta.dataset ? '脱敏编号 / 报案日期' : '演示案件编号 / 出险日期'}</th><th>案件类型</th><th>{meta.dataset ? '源表理赔金额（单位待确认）' : '赔付金额（元）'}</th></tr></thead><tbody>{cases.data.items.map(claim => <tr key={claim.id}><td><strong>{claim.id}</strong><small>{meta.dataset ? claim.reportedOn : claim.occurredOn}</small></td><td><span className="claim-type">{claim.type}</span></td><td>{money(claim.paidFen, false)}</td></tr>)}</tbody></table></div><div className="pagination"><span>共 {cases.data.total} 件</span><div><button className="icon-button" aria-label="上一页案件" disabled={page <= 1} onClick={() => setPage(p => p - 1)}><ChevronLeft size={16} /></button><span>{page} / {Math.max(1, Math.ceil(cases.data.total / 8))}</span><button className="icon-button" aria-label="下一页案件" disabled={page * 8 >= cases.data.total} onClick={() => setPage(p => p + 1)}><ChevronRight size={16} /></button></div></div></> : <div className="empty-state"><FileText size={32} /><p>{meta.dataset ? '当前条件下暂无匹配记录' : '当前筛选条件下暂无演示案件'}</p><button className="text-button" onClick={() => changeType('all')}>查看全部类型</button></div>}{district.adcode !== '100000' && <><div className="drawer-section-heading"><h3>所在地区 · 未来 7 天天气</h3></div><p className="weather-scope">天气为城市级演示预报，不代表区县局地实况。</p><Forecast cityCode={forecastCode} compact /></>}<div className="drawer-disclaimer"><ShieldCheck size={16} />历史理赔金额反映所选时期的案件分布，不代表当地出险概率。{meta.dataset ? '金额单位与实付口径待确认；天气仍为虚拟演示。' : '天气、案件均为虚拟演示数据。'}</div></div><div className="drawer-footer"><button className="primary-button" onClick={onClose}>返回地图<ArrowRight size={15} /></button></div></Modal>;
}
