import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { CLAIM_TYPES } from '../shared/types.js';
import { registry, createDemoSnapshot, createDemoWeather, today, yesterday } from './data.js';
import { createQWeatherForecast } from './qweather.js';
import { querySchema, summarize, paginateClaims, supportsClosedDateRange } from './queries.js';
import type { CommercialClaimPage, Snapshot, Summary, Weather } from '../shared/types.js';
import type { ConsularSafetyFeed } from '../shared/types.js';
import type { SessionVerifier } from './session-verifier.js';
import type { CommercialMeta } from './commercial-repository.js';

type CommercialServices = {
  verifySession: SessionVerifier;
  audience: 'internal' | 'customer';
  publicSummaryToken?: string;
  repository: { getMeta(audience?: 'internal' | 'customer'): Promise<CommercialMeta>; summarize(query: ReturnType<typeof querySchema.parse>): Promise<Summary>; listClaims?(query: ReturnType<typeof querySchema.parse>): Promise<import('../shared/types.js').CommercialClaimPage> };
  healthCheck?(): Promise<void>;
};
type CommercialRequest = express.Request & { verifiedSession?: Awaited<ReturnType<SessionVerifier>> };

function publicClaimPage(page: CommercialClaimPage): CommercialClaimPage {
  return {
    ...page,
    items: page.items.map(item => ({
      id: item.id, type: item.type,
      ...(item.activityType ? { activityType: item.activityType } : {}),
      ...(item.occurredOn ? { occurredOn: item.occurredOn } : {}),
      ...(item.reportedOn ? { reportedOn: item.reportedOn } : {}),
      ...(item.closedOn ? { closedOn: item.closedOn } : {}),
      ...(item.provinceCode ? { provinceCode: item.provinceCode } : {}),
      ...(item.cityCode ? { cityCode: item.cityCode } : {}),
      ...(item.districtCode ? { districtCode: item.districtCode } : {}),
      ...(item.regionName ? { regionName: item.regionName } : {}),
      ...(typeof item.paidFen === 'number' ? { paidFen: item.paidFen } : {}),
    })),
  };
}

export function createApp(options: { snapshot?: Snapshot; commercial?: CommercialServices; consularSafetyFeed?: { getSnapshot(): ConsularSafetyFeed; sync?(): Promise<void> }; weatherForecast?: (cityCode: string) => Promise<Weather>; nationalWeatherForecast?: () => Promise<import('../shared/types.js').NationalWeather> } = {}) {
  const mode = process.env.APP_MODE || (options.snapshot?.dataset ? 'pilot' : 'demo');
  const previewDemoEnabled = mode === 'demo'
    && process.env.VERCEL === '1'
    && process.env.VERCEL_ENV === 'preview'
    && process.env.SHOWCASE_DEMO_ENABLED === '1';
  const previewPilotEnabled = mode === 'pilot'
    && process.env.VERCEL === '1'
    && process.env.VERCEL_ENV === 'preview';
  const remotePilotEnabled = mode === 'pilot' && process.env.PILOT_ALLOW_REMOTE === 'true';
  const productionPilotEnabled = previewPilotEnabled || remotePilotEnabled;
  if (process.env.NODE_ENV === 'production' && mode !== 'commercial' && !previewDemoEnabled && !productionPilotEnabled) {
    throw new Error('Production startup is disabled outside commercial mode (Demo-only build).');
  }
  if (mode === 'commercial' && !options.commercial) throw new Error('商业模式必须注入真实会话验证器和生产数据库。');
  if (mode !== 'commercial' && process.env.NODE_ENV === 'production' && !previewDemoEnabled && !productionPilotEnabled) throw new Error('演示及本机验证模式不能在生产环境启动。');
  const pilot = !!options.snapshot?.dataset;
  const pilotMode = mode === 'pilot';
  if (mode === 'commercial' && pilot) throw new Error('商业模式不能使用本机验证快照。');
  const snapshot = options.snapshot || (pilotMode ? undefined : createDemoSnapshot());
  const weatherForecast = options.weatherForecast || createQWeatherForecast();
  const nationalWeatherForecast = options.nationalWeatherForecast;
  const app = express();
  app.disable('x-powered-by');
  if (process.env.VERCEL === '1') app.set('trust proxy', 1);
  if (pilotMode && !productionPilotEnabled) app.use((req, res, next) => {
    const remote = req.socket.remoteAddress;
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote || '');
    if (!local || !['127.0.0.1', 'localhost', '[::1]'].includes(req.hostname)) { res.status(403).json({ error: '真实数据验证仅限本机访问' }); return; }
    next();
  });
  app.use(helmet({ contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", 'https://webapi.amap.com', 'https://a.amap.com'],
    connectSrc: ["'self'", 'https://*.amap.com', 'https://*.autonavi.com', 'https://*.mapbox.com'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https://*.amap.com', 'https://*.autonavi.com', 'https://*.mapbox.com'],
    fontSrc: ["'self'", 'data:', 'https://*.mapbox.com'],
    styleSrc: ["'self'", "'unsafe-inline'"], workerSrc: ["'self'", 'blob:'],
    objectSrc: ["'none'"], upgradeInsecureRequests: null,
  } } }));
  app.get('/api/health', async (_req, res) => {
    if (mode === 'commercial') {
      try { await options.commercial!.healthCheck?.(); res.json({ status: 'ok', mode }); }
      catch { res.status(503).json({ status: 'unavailable', mode }); }
      return;
    }
    res.json({ status: 'ok', mode, ...(pilotMode && !pilot ? { data: 'awaiting-reviewed-baseline' } : {}) });
  });
  app.use('/api', rateLimit({ windowMs: 60000, limit: 180, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: '请求较频繁，请稍后再试。' } }));
  app.use('/api', (req, res, next) => {
    const started = Date.now();
    const requestId = randomUUID();
    res.set({ 'Cache-Control': 'no-store', 'X-Request-Id': requestId });
    res.on('finish', () => {
      if (process.env.NODE_ENV !== 'test') console.log(JSON.stringify({ requestId, method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - started }));
    });
    next();
  });
  if (mode === 'commercial' && options.commercial!.publicSummaryToken) {
    const token = Buffer.from(options.commercial!.publicSummaryToken);
    const authorizePublicSummary = (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const supplied = /^Bearer (.+)$/i.exec(req.get('authorization') || '')?.[1];
      const candidate = supplied ? Buffer.from(supplied) : Buffer.alloc(0);
      if (candidate.length !== token.length || !timingSafeEqual(candidate, token)) {
        res.status(401).json({ error: '未授权的数据服务请求。' }); return;
      }
      next();
    };
    app.get('/api/v1/public/meta', authorizePublicSummary, async (_req, res, next) => {
      try { res.json(await options.commercial!.repository.getMeta('customer')); } catch (error) { next(error); }
    });
    app.get('/api/v1/public/risk/summary', authorizePublicSummary, (req, res, next) => {
      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) { res.status(400).json({ error: '汇总查询参数无效。' }); return; }
      void options.commercial!.repository.summarize(parsed.data).then(result => res.json(result)).catch(next);
    });
    app.get('/api/v1/public/risk/claims', authorizePublicSummary, (req, res, next) => {
      const repository = options.commercial!.repository;
      if (!repository.listClaims) { res.status(503).json({ error: '案件明细服务暂不可用。' }); return; }
      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) { res.status(400).json({ error: '案件查询参数无效。' }); return; }
      const query = parsed.data;
      if ((query.province && !registry.provinces.some(region => region.adcode === query.province))
        || (query.city && !registry.cities.some(region => region.adcode === query.city && (!query.province || region.provinceCode === query.province)))
        || (query.district && !registry.districts.some(region => region.adcode === query.district
          && (!query.city || region.cityCode === query.city) && (!query.province || region.provinceCode === query.province)))
        || (query.unallocated && (query.province || query.city || query.district))) {
        res.status(404).json({ error: '地区不存在或筛选条件冲突。' }); return;
      }
      void repository.listClaims(query).then(result => res.json(publicClaimPage(result))).catch(next);
    });
  }
  if (mode === 'commercial') {
    app.use('/api/v1', async (req, res, next) => {
      let user: Awaited<ReturnType<SessionVerifier>> = null;
      if (options.commercial!.verifySession.configured) {
        try { user = await options.commercial!.verifySession(req); } catch { /* Verifier failures fail closed. */ }
      }
      (req as CommercialRequest).verifiedSession = user;
      if (req.path === '/session') {
        if (user && user.audience !== options.commercial!.audience) { res.status(403).json({ error: '当前账号未获准访问此版本。' }); return; }
        next(); return;
      }
      if (options.commercial!.verifySession.configured) {
        if (!user) { res.status(401).json({ error: '登录状态无效或已过期。' }); return; }
        if (user.audience !== options.commercial!.audience) { res.status(403).json({ error: '当前账号未获准访问此版本。' }); return; }
      }
      next();
    });
  }
  app.get('/api/v1/session', (req, res) => {
    if (mode === 'commercial') {
      const user = (req as CommercialRequest).verifiedSession;
      res.json({ mode, displayName: user?.displayName || '', authenticated: !!user });
      return;
    }
    res.json({ mode, displayName: pilot ? '本机数据验证' : '体验账号', authenticated: false });
  });
  app.get('/api/v1/notices/consular-safety', async (_req, res, next) => {
    const feed = options.consularSafetyFeed;
    const lastAttemptAt = feed?.getSnapshot().lastAttemptAt;
    if (feed?.sync && (!lastAttemptAt || Date.now() - Date.parse(lastAttemptAt) >= 2 * 60 * 60 * 1000)) {
      if (process.env.VERCEL === '1') {
        try { await feed.sync(); } catch (error) { next(error); return; }
      } else {
        void feed.sync().catch(error => console.error('[consular-safety] background sync failed', error));
      }
    }
    res.json(options.consularSafetyFeed?.getSnapshot() || {
      sourceUrl: 'https://cs.mfa.gov.cn/aqtx/', items: [], lastAttemptAt: null, lastSuccessAt: null, lastError: null,
    });
  });
  app.get('/api/v1/geocode', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query.length < 2 || query.length > 80) { res.status(400).json({ error: '目的地关键词长度无效。' }); return; }
    const token = process.env.MAPBOX_ACCESS_TOKEN || process.env.VITE_MAPBOX_ACCESS_TOKEN;
    if (!token) { res.status(503).json({ error: '全球目的地搜索暂未配置。' }); return; }
    const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`);
    url.searchParams.set('access_token', token);
    url.searchParams.set('autocomplete', 'true');
    url.searchParams.set('language', 'zh-Hans');
    url.searchParams.set('limit', '6');
    url.searchParams.set('types', 'country,region,place,locality');
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!response.ok) { res.status(502).json({ error: '全球目的地搜索暂不可用。' }); return; }
      const payload = await response.json() as { features?: { id?: string; text?: string; place_name?: string; place_type?: string[]; center?: [number, number] }[] };
      const features = (payload.features || []).filter(feature => feature.id && feature.text && feature.place_name && feature.center?.length === 2).map(feature => ({
        id: feature.id, text: feature.text, placeName: feature.place_name, type: feature.place_type?.[0] || 'place', center: feature.center,
      }));
      res.json({ features });
    } catch { res.status(502).json({ error: '全球目的地搜索暂不可用。' }); }
  });
  app.get('/api/v1/meta', async (req, res, next) => {
    if (pilotMode && !pilot) { res.status(503).json({ error: '尚无已审核并激活的理赔基线；完成基线复核和独立发布后即可加载数据。' }); return; }
    if (mode === 'commercial') {
      try { res.json(await options.commercial!.repository.getMeta((req as CommercialRequest).verifiedSession?.audience)); } catch (error) { next(error); }
      return;
    }
    const currentSnapshot = snapshot!;
    res.json({ ...registry, claimTypes: currentSnapshot.claimTypes || CLAIM_TYPES, today, latestDate: currentSnapshot.dataset?.latestDate || yesterday,
      mode, features: { claimsDetails: true, weather: true, amountMetric: true }, ...(currentSnapshot.dataset ? { dataset: currentSnapshot.dataset } : {}) });
  });
  app.get(['/api/v1/risk/summary', '/api/v1/risk/claims'], (req, res, next) => {
    if (pilotMode && !pilot) { res.status(503).json({ error: '尚无已审核并激活的理赔基线，未发布暂存数据不会展示。' }); return; }
    const currentSnapshot = snapshot!;
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) { res.status(400).json({ error: '筛选参数无效，请检查日期范围和页码。' }); return; }
    const query = parsed.data;
    if (pilot && !supportsClosedDateRange(currentSnapshot, query)) {
      res.status(400).json({ error: '该统计日期边界与已验证的结案查询区间不一致，请使用全部历史或系统提供的统计周期。' }); return;
    }
    if ((query.province && !registry.provinces.some(p => p.adcode === query.province))
      || (query.city && !registry.cities.some(c => c.adcode === query.city && (!query.province || c.provinceCode === query.province)))) {
      res.status(404).json({ error: '地区不存在。' }); return;
    }
    if ((query.district && !registry.districts.some(d => d.adcode === query.district && (!query.city || d.cityCode === query.city) && (!query.province || d.provinceCode === query.province)))
      || (query.unallocated && (query.province || query.city || query.district))) { res.status(400).json({ error: '地区筛选条件无效或相互冲突。' }); return; }
    if (req.path.endsWith('/claims')) {
      if ((!query.district && !query.city && !query.province && !pilot) || (query.district && !registry.districts.some(c => c.adcode === query.district && (!query.city || c.cityCode === query.city) && (!query.province || c.provinceCode === query.province)))) { res.status(400).json({ error: '请选择有效地区。' }); return; }
      if (mode === 'commercial' && options.commercial!.repository.listClaims) {
        options.commercial!.repository.listClaims(query).then(result => res.json(publicClaimPage(result))).catch(next);
      } else res.json(paginateClaims(currentSnapshot, registry, query));
    } else if (mode === 'commercial') {
      void options.commercial!.repository.summarize(query).then(result => res.json(result)).catch(next);
    } else res.json(summarize(currentSnapshot, registry, query));
  });
  app.get('/api/v1/weather', async (req, res) => {
    const city = req.query.city;
    const source = req.query.source;
    if (mode === 'commercial' && source === 'demo') { res.status(404).json({ error: '生产模式不提供演示天气数据。' }); return; }
    if (source !== undefined && source !== 'demo') { res.status(400).json({ error: '天气来源参数无效。' }); return; }
    if (city && (typeof city !== 'string' || ![...registry.cities, ...registry.provinces, ...registry.districts].some(c => c.adcode === city))) {
      res.status(404).json({ error: '地区不存在。' }); return;
    }
    if (mode === 'commercial' && !weatherForecast) { res.status(503).json({ error: '生产天气服务尚未配置。' }); return; }
    if (city && source !== 'demo' && weatherForecast) {
      try { res.json(await weatherForecast(city)); }
      catch { res.status(502).json({ error: '天气服务暂不可用，请稍后重试。' }); }
      return;
    }
    if (mode === 'commercial') { res.status(400).json({ error: '请提供地区编码。' }); return; }
    res.json(createDemoWeather(city as string | undefined));
  });
  app.get('/api/v1/weather/national/forecast', async (_req, res) => {
    if (!nationalWeatherForecast) { res.status(mode === 'commercial' ? 503 : 404).json({ error: mode === 'commercial' ? '生产天气服务尚未配置。' : '全国真实天气服务未在此版本开放。' }); return; }
    try {
      const national = await nationalWeatherForecast();
      res.json({ source: national.source, sourceUrl: national.sourceUrl, attributions: national.attributions,
        issuedAt: national.issuedAt, fetchedAt: national.fetchedAt, days: national.days, risks: national.risks,
        monitoredRegions: national.monitoredRegions, failedRegions: national.failedRegions, stale: national.stale });
    } catch { res.status(502).json({ error: '全国天气服务暂不可用，请稍后重试。' }); }
  });
  app.get('/api/v1/weather/national/alerts', async (req, res) => {
    if (!nationalWeatherForecast) { res.status(mode === 'commercial' ? 503 : 404).json({ error: mode === 'commercial' ? '生产天气服务尚未配置。' : '全国真实天气服务未在此版本开放。' }); return; }
    const excludeSeverity = req.query.excludeSeverity;
    if (excludeSeverity !== undefined && excludeSeverity !== 'minor') { res.status(400).json({ error: '预警等级参数无效。' }); return; }
    try {
      const national = await nationalWeatherForecast();
      const alerts = excludeSeverity === 'minor' ? national.alerts.filter(alert => alert.severity !== 'minor') : national.alerts;
      res.json({ source: national.source, sourceUrl: national.sourceUrl, attributions: national.attributions,
        issuedAt: national.issuedAt, fetchedAt: national.fetchedAt, alerts, alertFailedRegions: national.alertFailedRegions, stale: national.stale });
    } catch { res.status(502).json({ error: '全国天气服务暂不可用，请稍后重试。' }); }
  });
  app.get('/api/v1/weather/national', async (req, res) => {
    if (!nationalWeatherForecast) { res.status(mode === 'commercial' ? 503 : 404).json({ error: mode === 'commercial' ? '生产天气服务尚未配置。' : '全国真实天气服务未在此版本开放。' }); return; }
    const excludeSeverity = req.query.excludeSeverity;
    if (excludeSeverity !== undefined && excludeSeverity !== 'minor') { res.status(400).json({ error: '预警等级参数无效。' }); return; }
    try {
      const national = await nationalWeatherForecast();
      res.json(excludeSeverity === 'minor' ? { ...national, alerts: national.alerts.filter(alert => alert.severity !== 'minor') } : national);
    }
    catch { res.status(502).json({ error: '全国天气服务暂不可用，请稍后重试。' }); }
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: '接口不存在。' }));
  app.use('/api', (error: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) { next(error); return; }
    if (process.env.NODE_ENV !== 'test') console.error(JSON.stringify({ requestId: res.getHeader('X-Request-Id'), path: req.path, status: 500 }));
    res.status(500).json({ error: '服务暂不可用。', requestId: res.getHeader('X-Request-Id') });
  });
  const dist = path.resolve('dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { maxAge: '1h' }));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  return app;
}
