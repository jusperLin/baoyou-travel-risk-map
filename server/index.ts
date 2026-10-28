import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { createApp } = await import('./app.js');
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
if (process.env.APP_MODE === 'pilot' && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('真实理赔验证仅允许监听本机');
const mode = process.env.APP_MODE || 'demo';
let snapshot;
let closeCommercial = async () => {};
let options = {};
if (mode === 'pilot') snapshot = await (await import('./claims-store.js')).loadClaimsSnapshot();
if (mode === 'commercial') {
  if (process.env.NODE_ENV !== 'production') throw new Error('商业模式必须显式以 NODE_ENV=production 启动。');
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('商业模式缺少 DATABASE_URL。');
  const { openPostgresClaimsDb } = await import('./postgres-claims-db.js');
  const { CommercialRepository } = await import('./commercial-repository.js');
  const { registry, today } = await import('./data.js');
  const { createSessionVerifier } = await import('./session-verifier.js');
  const database = await openPostgresClaimsDb(connectionString, Number(process.env.DATABASE_POOL_SIZE || 5));
  const repository = new CommercialRepository(database.pool, registry, today);
  const meta = await repository.getMeta();
  await repository.verifyApiRole();
  if (meta.latestDate < meta.dataInfo.earliestDate) throw new Error('生产数据日期范围无效。');
  const verifySession = createSessionVerifier();
  if (!verifySession.configured) throw new Error('商业模式缺少安全的 SSO 验证端点配置。');
  const audience = process.env.COMMERCIAL_AUDIENCE === 'customer' ? 'customer' : 'internal';
  if (audience === 'customer' && (!process.env.CUSTOMER_RELEASE_APPROVAL_REF || !process.env.PRIVACY_REVIEW_APPROVAL_REF)) {
    throw new Error('客户访问必须配置业务发布和隐私评审批准编号。');
  }
  options = { commercial: { repository, verifySession, audience, healthCheck: () => repository.healthCheck() } };
  closeCommercial = () => repository.close();
}
const server = createApp({ ...options, snapshot }).listen(port, host, () => console.log(`Baoyou ${mode} API: http://${host}:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => { void closeCommercial().finally(() => process.exit(0)); }));
