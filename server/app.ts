import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { CLAIM_TYPES } from '../shared/types.js';
import { registry, createDemoSnapshot, createDemoWeather, today, yesterday } from './data.js';
import { querySchema, summarize, paginateClaims } from './queries.js';
import type { Snapshot, Summary } from '../shared/types.js';
import type { SessionVerifier } from './session-verifier.js';
import type { CommercialMeta } from './commercial-repository.js';

type CommercialServices = {
  verifySession: SessionVerifier;
  audience: 'internal' | 'customer';
  repository: { getMeta(audience?: 'internal' | 'customer'): Promise<CommercialMeta>; summarize(query: ReturnType<typeof querySchema.parse>): Promise<Summary> };
  healthCheck?(): Promise<void>;
};
type CommercialRequest = express.Request & { verifiedSession?: Awaited<ReturnType<SessionVerifier>> };

export function createApp(options: { snapshot?: Snapshot; commercial?: CommercialServices } = {}) {
  const mode = process.env.APP_MODE || (options.snapshot?.dataset ? 'pilot' : 'demo');
  const previewDemoEnabled = mode === 'demo'
    && process.env.VERCEL === '1'
    && process.env.VERCEL_ENV === 'preview'
    && process.env.SHOWCASE_DEMO_ENABLED === '1';
  if (process.env.NODE_ENV === 'production' && mode !== 'commercial' && !previewDemoEnabled) {
    throw new Error('Production startup is disabled outside commercial mode (Demo-only build).');
  }
  if (mode === 'commercial' && !options.commercial) throw new Error('商业模式必须注入真实会话验证器和生产数据库。');
  if (mode === 'commercial' && !options.commercial!.verifySession.configured) throw new Error('商业模式会话验证器未配置。');
  if (mode !== 'commercial' && process.env.NODE_ENV === 'production' && !previewDemoEnabled) throw new Error('演示及本机验证模式不能在生产环境启动。');
  const pilot = !!options.snapshot?.dataset;
  if (process.env.APP_MODE === 'pilot' && !pilot) throw new Error('本地验证模式必须加载真实导入批次，不能回退演示数据');
  if (mode === 'commercial' && pilot) throw new Error('商业模式不能使用本机验证快照。');
  const snapshot = options.snapshot || createDemoSnapshot();
  const app = express();
  app.disable('x-powered-by');
  if (pilot) app.use((req, res, next) => {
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
    res.json({ status: 'ok', mode });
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
  if (mode === 'commercial') {
    app.use('/api/v1', async (req, res, next) => {
      let user: Awaited<ReturnType<SessionVerifier>> = null;
      try { user = await options.commercial!.verifySession(req); } catch { /* Verifier failures fail closed. */ }
      (req as CommercialRequest).verifiedSession = user;
      if (req.path === '/session') {
        if (user && user.audience !== options.commercial!.audience) { res.status(403).json({ error: '当前账号未获准访问此版本。' }); return; }
        next(); return;
      }
      if (!user) { res.status(401).json({ error: '登录状态无效或已过期。' }); return; }
      if (user.audience !== options.commercial!.audience) { res.status(403).json({ error: '当前账号未获准访问此版本。' }); return; }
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
  app.get('/api/v1/meta', async (req, res, next) => {
    if (mode === 'commercial') {
      try { res.json(await options.commercial!.repository.getMeta((req as CommercialRequest).verifiedSession?.audience)); } catch (error) { next(error); }
      return;
    }
    res.json({ ...registry, claimTypes: snapshot.claimTypes || CLAIM_TYPES, today, latestDate: snapshot.dataset?.latestDate || yesterday,
      mode, features: { claimsDetails: true, weather: true, amountMetric: true }, ...(snapshot.dataset ? { dataset: snapshot.dataset } : {}) });
  });
  app.get(['/api/v1/risk/summary', '/api/v1/risk/claims'], (req, res, next) => {
    if (mode === 'commercial' && req.path.endsWith('/claims')) { res.status(404).json({ error: '案件级明细未向此版本开放。' }); return; }
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) { res.status(400).json({ error: '筛选参数无效，请检查日期范围和页码。' }); return; }
    const query = parsed.data;
    if ((query.province && !registry.provinces.some(p => p.adcode === query.province))
      || (query.city && !registry.cities.some(c => c.adcode === query.city && (!query.province || c.provinceCode === query.province)))) {
      res.status(404).json({ error: '地区不存在。' }); return;
    }
    if (mode === 'commercial' && req.path.endsWith('/summary') && query.district) {
      res.status(400).json({ error: '此版本只开放地区汇总，不支持区县案件明细查询。' }); return;
    }
    if (mode === 'commercial' && req.path.endsWith('/summary') && (query.province || query.city || query.type !== 'all')) {
      res.status(400).json({ error: '首发版本固定开放全国省级汇总及全部案件类型，暂不开放下级筛选。' }); return;
    }
    if (req.path.endsWith('/claims')) {
      if ((!query.district && !query.city && !pilot) || (query.district && !registry.districts.some(c => c.adcode === query.district && (!query.city || c.cityCode === query.city) && (!query.province || c.provinceCode === query.province)))) { res.status(400).json({ error: '请选择有效区县或城市。' }); return; }
      res.json(paginateClaims(snapshot, registry, query));
    } else if (mode === 'commercial') {
      void options.commercial!.repository.summarize(query).then(result => res.json(result)).catch(next);
    } else res.json(summarize(snapshot, registry, query));
  });
  app.get('/api/v1/weather', (req, res) => {
    if (mode === 'commercial') { res.status(404).json({ error: '天气服务未在此版本开放。' }); return; }
    const city = req.query.city;
    if (city && (typeof city !== 'string' || ![...registry.cities, ...registry.provinces, ...registry.districts].some(c => c.adcode === city))) {
      res.status(404).json({ error: '地区不存在。' }); return;
    }
    res.json(createDemoWeather(city as string | undefined));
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
