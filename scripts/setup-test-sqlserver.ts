import '../server/load-local-env.js';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveClaimsDataEnvironment } from '../server/claims-database-config.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';
import { spawnSync } from 'node:child_process';

const target = resolveClaimsDataEnvironment();
if (target.environment !== 'test') throw new Error('本机 SQL Server 初始化命令只允许 test 环境。');
const databaseName = 'TRM_Claims_Test';
const existingName = process.env.CLAIMS_TEST_SQLSERVER_DATABASE?.trim();
if (existingName && existingName !== databaseName) throw new Error(`拒绝使用非项目测试库名称：${existingName}`);
process.env.CLAIMS_TEST_SQLSERVER_DATABASE = databaseName;

const config = await openSqlServerClaimsDb('admin', 'master');
try {
  const auth = await config.query<{ value_in_use: number }>("SELECT value_in_use FROM sys.configurations WHERE name=N'contained database authentication'");
  if (auth.rows[0]?.value_in_use !== 1) {
    throw new Error('SQL Server 尚未启用 contained database authentication。该实例级设置需 DBA 明确批准后启用；安装脚本不会自动扩大实例认证范围。');
  }
  await config.query(`IF DB_ID(N'${databaseName}') IS NULL EXEC(N'CREATE DATABASE [${databaseName}] CONTAINMENT=PARTIAL')`);
} finally {
  await config.close();
}

const migration = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/migrate-claims-sqlserver.ts', 'test'], { encoding: 'utf8', env: { ...process.env, CLAIMS_DATA_ENVIRONMENT: 'test', CLAIMS_TEST_SQLSERVER_DATABASE: databaseName } });
if (migration.status !== 0) throw new Error(migration.stderr.trim() || migration.stdout.trim() || 'SQL Server 迁移执行失败。');
process.stdout.write(migration.stdout);

const database = await openSqlServerClaimsDb('admin', databaseName);
const roleNames = ['api', 'pilot_api', 'importer', 'reviewer', 'releaser', 'consular_sync'] as const;
const users = Object.fromEntries(roleNames.map(role => [role, process.env[`CLAIMS_TEST_${role.toUpperCase()}_USER`]?.trim() || `claims_${role}_user`])) as Record<typeof roleNames[number], string>;
const passwords = Object.fromEntries(roleNames.map(role => [role, process.env[`CLAIMS_TEST_${role.toUpperCase()}_PASSWORD`]?.trim() || randomBytes(36).toString('base64url')]));
try {
  for (const role of roleNames) {
    const user = users[role];
    const sqlUser = user.replace(/]/g, ']]');
    const exists = await database.query<{ user_id: number }>('SELECT DATABASE_PRINCIPAL_ID(@p1) AS user_id', [user]);
    const action = exists.rows[0]?.user_id ? 'ALTER USER' : 'CREATE USER';
    await database.query(`DECLARE @password nvarchar(128)=@p1; DECLARE @sql nvarchar(max)=N'${action} [${sqlUser}] WITH PASSWORD='+QUOTENAME(@password,'''')+N', DEFAULT_SCHEMA=[dbo]'; EXEC(@sql);`, [passwords[role]]);
    const membership = await database.query<{ member_id: number }>(`SELECT drm.member_principal_id AS member_id
      FROM sys.database_role_members drm JOIN sys.database_principals r ON r.principal_id=drm.role_principal_id
      JOIN sys.database_principals u ON u.principal_id=drm.member_principal_id WHERE r.name=N'claims_${role}' AND u.name=@p1`, [user]);
    if (!membership.rows.length) await database.query(`ALTER ROLE [claims_${role}] ADD MEMBER [${sqlUser}]`);
  }
} finally {
  await database.close();
}

const envPath = resolve('.env.claims.local');
const current = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
const updates: Record<string, string> = {
  CLAIMS_DATA_ENVIRONMENT: 'test',
  CLAIMS_DATABASE_PROVIDER: 'sqlserver',
  CLAIMS_TEST_SQLSERVER_DATABASE: databaseName,
  CLAIMS_SQLSERVER_SERVER: process.env.CLAIMS_SQLSERVER_SERVER?.trim() || 'localhost',
  CLAIMS_SQLSERVER_DRIVER: process.env.CLAIMS_SQLSERVER_DRIVER?.trim() || 'ODBC Driver 18 for SQL Server',
  CLAIMS_SQLSERVER_ADMIN_TRUSTED: 'true',
  CLAIMS_SQLSERVER_ENCRYPT: 'false',
  CLAIMS_SQLSERVER_TRUST_SERVER_CERTIFICATE: 'false',
  ...Object.fromEntries(roleNames.map(role => [`CLAIMS_TEST_${role.toUpperCase()}_USER`, users[role]])),
  ...Object.fromEntries(roleNames.map(role => [`CLAIMS_TEST_${role.toUpperCase()}_PASSWORD`, passwords[role]])),
};
const obsoleteSetting = /^(?:SUPABASE_[A-Z0-9_]+|CLAIMS_(?:TEST|PRODUCTION)_API_DATABASE_URL|CLAIMS_(?:TEST|PRODUCTION)_(?:ADMIN|IMPORTER|REVIEWER|RELEASER)_DATABASE_URL|CLAIMS_TEST_IMPORTER_LOGIN_PASSWORD)=/;
const lines = current.split(/\r?\n/).filter(line => !obsoleteSetting.test(line));
const names = new Set(Object.keys(updates));
const retained = lines.filter(line => !names.has(line.split('=', 1)[0]));
while (retained.length && retained.at(-1) === '') retained.pop();
retained.push('', '# SQL Server 本机理赔测试环境（账号密码由 setup-test-sqlserver 自动生成）');
for (const [key, value] of Object.entries(updates)) retained.push(`${key}=${value}`);
const temporaryPath = `${envPath}.${process.pid}.tmp`;
writeFileSync(temporaryPath, `${retained.join('\n')}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
try { renameSync(temporaryPath, envPath); }
catch (error) { if (existsSync(temporaryPath)) unlinkSync(temporaryPath); throw error; }

console.log(JSON.stringify({ environment: 'test', database: databaseName, containedUsersCreated: roleNames.length, secretsWrittenTo: '.env.claims.local' }, null, 2));
