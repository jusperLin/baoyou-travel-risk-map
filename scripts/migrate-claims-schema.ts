import { initializePostgresClaimsDb, openPostgresClaimsDb } from '../server/postgres-claims-db.js';
import { claimsCliDatabaseUrl } from '../server/claims-cli-database-url.js';

const connectionString = claimsCliDatabaseUrl('admin');
const database = await openPostgresClaimsDb(connectionString, 1);
try {
  await initializePostgresClaimsDb(database);
  console.log('理赔表与汇总白名单函数已初始化。接下来由数据库管理员创建生产角色并执行 claims-production-grants.sql。');
} finally { await database.close(); }
