import './load-local-env.js';
import type { ConsularSafetyFeed } from '../shared/types.js';
const { createApp } = await import('./app.js');
const { createNationalWeatherForecast } = await import('./national-weather.js');
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
if (process.env.APP_MODE === 'pilot' && !['127.0.0.1', 'localhost', '::1'].includes(host)
  && process.env.PILOT_ALLOW_REMOTE !== 'true') throw new Error('真实理赔验证仅允许监听本机');
const mode = process.env.APP_MODE || 'demo';
let snapshot;
let closeCommercial = async () => {};
let closePilotDatabase = async () => {};
let options = {};
let consularSafetyFeed: { start(): void; stop(): void; getSnapshot(): ConsularSafetyFeed } | undefined;
if (mode === 'pilot') {
  if (process.env.CLAIMS_DATABASE_PROVIDER !== 'sqlserver') {
    throw new Error('理赔试点服务只允许使用 SQL Server；PGlite 仅用于自动化测试。');
  }
  const [{ openSqlServerClaimsDb }, { loadClaimsSnapshotFromDatabase }] = await Promise.all([
    import('./sqlserver-claims-db.js'), import('./claims-store.js'),
  ]);
  const database = await openSqlServerClaimsDb('pilot_api');
  try {
    snapshot = await loadClaimsSnapshotFromDatabase(database, { requireReleased: true, previewLatestStaged: true });
    closePilotDatabase = () => database.close();
  } catch (error) {
    await database.close();
    if (!(error instanceof Error) || error.message !== '尚无有效理赔批次，请先运行 claims:stage') throw error;
    console.warn('No released claims baseline; local API will serve readiness errors without falling back to demo data.');
  }
}
if (mode !== 'commercial') {
  const { ConsularSafetyFeedService } = await import('./consular-safety.js');
  consularSafetyFeed = new ConsularSafetyFeedService();
}
if (mode === 'commercial') {
  if (process.env.NODE_ENV !== 'production') throw new Error('商业模式必须显式以 NODE_ENV=production 启动。');
  const { openSqlServerClaimsDb } = await import('./sqlserver-claims-db.js');
  const { CommercialRepository } = await import('./commercial-repository.js');
  const { registry, today } = await import('./data.js');
  const { createSessionVerifier } = await import('./session-verifier.js');
  const database = await openSqlServerClaimsDb('api');
  const repository = new CommercialRepository(database, registry, today, !!process.env.QWEATHER_API_HOST?.trim() && !!process.env.QWEATHER_API_KEY?.trim());
  const meta = await repository.getMeta();
  await repository.verifyApiRole();
  if (meta.latestDate < meta.dataInfo.earliestDate) throw new Error('生产数据日期范围无效。');
  const verifySession = createSessionVerifier();
  const publicSummaryToken = process.env.CLAIMS_PUBLIC_API_TOKEN?.trim();
  if (publicSummaryToken && publicSummaryToken.length < 32) throw new Error('CLAIMS_PUBLIC_API_TOKEN 至少需要 32 个字符的高熵服务令牌。');
  if (publicSummaryToken && (!process.env.CUSTOMER_RELEASE_APPROVAL_REF?.trim() || !process.env.PRIVACY_REVIEW_APPROVAL_REF?.trim())) {
    throw new Error('Pages 公共汇总接口必须配置客户发布和隐私评审批准编号。');
  }
  const audience = process.env.COMMERCIAL_AUDIENCE === 'customer' ? 'customer' : 'internal';
  if (audience === 'customer' && (!process.env.CUSTOMER_RELEASE_APPROVAL_REF || !process.env.PRIVACY_REVIEW_APPROVAL_REF)) {
    throw new Error('客户访问必须配置业务发布和隐私评审批准编号。');
  }
  options = { commercial: { repository, verifySession, audience, publicSummaryToken,
    healthCheck: () => repository.healthCheck() } };
  closeCommercial = () => repository.close();
}
const qweather = await import('./qweather.js');
const weatherForecast = qweather.createQWeatherForecast();
const weatherAlert = qweather.createQWeatherAlert();
const nationalWeatherForecast = weatherForecast && weatherAlert
  ? createNationalWeatherForecast(async code => weatherForecast(code), async code => weatherAlert(code))
  : undefined;
const server = createApp({ ...options, snapshot, consularSafetyFeed, weatherForecast, nationalWeatherForecast }).listen(port, host, () => {
  console.log(`Baoyou ${mode} API: http://${host}:${port}`);
  consularSafetyFeed?.start();
});
server.on('close', () => consularSafetyFeed?.stop());
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => {
  void Promise.all([closeCommercial(), closePilotDatabase()]).finally(() => process.exit(0));
}));
