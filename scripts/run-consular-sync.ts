import '../server/load-local-env.js';
import { createHash, randomUUID } from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { claimsSqlServerServer, resolveClaimsDataEnvironment } from '../server/claims-database-config.js';
import { ConsularSafetyFeedService } from '../server/consular-safety.js';
import { CONSULAR_SOURCE_CONFIGS } from '../server/consular-safety.js';
import { projectConsularPublicSnapshot } from '../server/consular-public-snapshot.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';
import { loadConsularSafetyState, saveConsularSafetyState } from '../server/sqlserver-consular-safety-store.js';
import type { ConsularSafetyFeed } from '../shared/types.js';

const selected = resolveClaimsDataEnvironment();
if (selected.environment !== 'production') throw new Error('正式资讯同步任务只允许 CLAIMS_DATA_ENVIRONMENT=production。');
if (process.env.CLAIMS_PRODUCTION_CONSULAR_SYNC_TRUSTED !== 'true') throw new Error('正式资讯同步必须使用受控 Windows 服务账号集成认证。');
if (['localhost', '.', 'lpc:localhost'].includes(claimsSqlServerServer().toLowerCase())) throw new Error('正式资讯同步不得连接本机 SQL Server。');

const bucket = process.env.CONSULAR_R2_BUCKET?.trim();
const accountId = process.env.CONSULAR_R2_ACCOUNT_ID?.trim();
const accessKeyId = process.env.CONSULAR_R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.CONSULAR_R2_SECRET_ACCESS_KEY?.trim();
const objectKey = process.env.CONSULAR_R2_OBJECT_KEY?.trim() || 'consular/current.json';
if (!bucket || !accountId || !accessKeyId || !secretAccessKey) throw new Error('Cloudflare R2 生产快照配置不完整。');

const database = await openSqlServerClaimsDb('consular_sync');
const runId = randomUUID();
let leaseHeld = false;
let runStatus = 'failed';
let errorSummary: string | null = null;
let feed: ConsularSafetyFeed | undefined;
const leaseMinutes = 180;

try {
  const lease = await database.transaction(transaction => transaction.query(
    `UPDATE dbo.consular_sync_lease WITH (UPDLOCK, ROWLOCK)
       SET owner=$1, expires_at=DATEADD(minute, ${leaseMinutes}, SYSUTCDATETIME())
     WHERE id=1 AND (owner IS NULL OR expires_at < SYSUTCDATETIME())`, [runId]));
  if (!lease.rowCount) throw new Error('已有国际动态同步任务运行；本次不启动第二个实例。');
  leaseHeld = true;

  const initialState = await loadConsularSafetyState(database);
  await database.query(
    `INSERT dbo.consular_sync_run(run_id, started_at, status, source_count)
     VALUES($1, SYSUTCDATETIME(), 'running', $2)`, [runId, CONSULAR_SOURCE_CONFIGS.length]);

  const service = new ConsularSafetyFeedService({
    initialState,
    persistState: state => saveConsularSafetyState(database, state),
  });
  await service.sync();
  feed = service.getSnapshot();

  if (feed.lastError || feed.lastSuccessAt === initialState.lastSuccessAt) {
    runStatus = 'stored_not_published';
    errorSummary = feed.lastError || '本轮未获得新的完整同步结果；公开快照保持不变。';
  } else {
    const snapshot = projectConsularPublicSnapshot(feed);
    const body = JSON.stringify(snapshot);
    const s3 = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
    try {
      await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: body,
        ContentType: 'application/json; charset=utf-8',
        CacheControl: 'public, max-age=300, s-maxage=300',
        Metadata: { sha256: createHash('sha256').update(body).digest('hex') },
      }));
    } finally { s3.destroy(); }
    runStatus = 'published';
  }
} catch (error) {
  errorSummary = error instanceof Error ? error.message.slice(0, 2000) : '未知同步错误';
  if (!leaseHeld) throw error;
  console.error(`国际动态同步未完成：${errorSummary}`);
} finally {
  if (leaseHeld) {
    await database.query(
      `UPDATE dbo.consular_sync_run SET completed_at=SYSUTCDATETIME(), status=$1, published_count=$2, error_summary=$3 WHERE run_id=$4`,
      [runStatus, feed?.publishedCount ?? null, errorSummary, runId]).catch(() => {});
    await database.query(
      `UPDATE dbo.consular_sync_lease SET owner=NULL, expires_at=NULL WHERE id=1 AND owner=$1`, [runId]).catch(() => {});
  }
  await database.close();
}

if (runStatus !== 'published') process.exitCode = 1;
console.log(JSON.stringify({ runId, status: runStatus, publishedCount: feed?.publishedCount ?? 0, sourceCount: CONSULAR_SOURCE_CONFIGS.length, error: errorSummary }));
