export type ClaimsDataEnvironment = 'test' | 'production';
export type ClaimsDatabaseRole = 'api' | 'pilot_api' | 'admin' | 'importer' | 'reviewer' | 'releaser' | 'consular_sync';
export type ClaimsDatabaseEnvironment = Record<string, string | undefined>;

function required(environment: ClaimsDatabaseEnvironment, key: string): string {
  const value = environment[key]?.trim();
  if (!value) throw new Error(`缺少必需环境变量 ${key}。`);
  return value;
}

export function resolveClaimsDataEnvironment(environment: ClaimsDatabaseEnvironment = process.env) {
  const selected = required(environment, 'CLAIMS_DATA_ENVIRONMENT');
  if (selected !== 'test' && selected !== 'production') {
    throw new Error('CLAIMS_DATA_ENVIRONMENT 只能是 test 或 production。');
  }
  if (environment.VERCEL === '1') {
    const vercelEnvironment = environment.VERCEL_ENV;
    const expectedEnvironment = vercelEnvironment === 'production' ? 'production'
      : vercelEnvironment === 'preview' ? 'test' : null;
    if (!expectedEnvironment || selected !== expectedEnvironment) {
      throw new Error(`Vercel ${vercelEnvironment || 'unknown'} 部署不得使用 SQL Server ${selected} 环境。`);
    }
  }
  return { environment: selected as ClaimsDataEnvironment };
}

export function claimsDatabaseConfig(
  role: ClaimsDatabaseRole,
  environment: ClaimsDatabaseEnvironment = process.env,
) {
  const target = resolveClaimsDataEnvironment(environment);
  const scope = target.environment.toUpperCase();
  const expectedDatabase = target.environment === 'test' ? 'TRM_Claims_Test' : 'TRM_Claims_Production';
  const database = environment[`CLAIMS_${scope}_SQLSERVER_DATABASE`]?.trim() || expectedDatabase;
  if (database !== expectedDatabase) throw new Error(`${scope} SQL Server 数据库必须使用项目专用名称 ${expectedDatabase}。`);
  const server = environment.CLAIMS_SQLSERVER_SERVER?.trim() || 'localhost';
  const driver = environment.CLAIMS_SQLSERVER_DRIVER?.trim() || 'ODBC Driver 18 for SQL Server';
  if (!/^ODBC Driver \d+ for SQL Server$/.test(driver)) throw new Error('CLAIMS_SQLSERVER_DRIVER 必须是受支持的 Microsoft ODBC Driver 名称。');
  const trustedConnection = role === 'admin' && environment.CLAIMS_SQLSERVER_ADMIN_TRUSTED !== 'false'
    || role === 'consular_sync' && environment[`CLAIMS_${scope}_CONSULAR_SYNC_TRUSTED`] === 'true';
  const passwordKey = `CLAIMS_${scope}_${role.toUpperCase()}_PASSWORD`;
  const userKey = `CLAIMS_${scope}_${role.toUpperCase()}_USER`;
  const user = trustedConnection ? undefined : environment[userKey]?.trim() || `claims_${role}_user`;
  const password = trustedConnection ? undefined : required(environment, passwordKey);

  if (environment.VERCEL === '1' && (trustedConnection || server === 'localhost' || server === '.')) {
    throw new Error('Vercel 部署不得使用本机 SQL Server 或 Windows 集成认证。');
  }

  return {
    server,
    database,
    driver,
    user,
    password,
    trustedConnection,
    encrypt: environment.CLAIMS_SQLSERVER_ENCRYPT === undefined
      ? !['localhost', '.', 'lpc:localhost'].includes(server.toLowerCase())
      : environment.CLAIMS_SQLSERVER_ENCRYPT !== 'false',
    trustServerCertificate: environment.CLAIMS_SQLSERVER_TRUST_SERVER_CERTIFICATE === 'true',
    connectionTimeout: 10000,
    requestTimeout: 30000,
    pool: { max: role === 'api' ? Number(environment.DATABASE_POOL_SIZE || 2) : 1, min: 0, idleTimeoutMillis: 30000 },
  };
}

export function claimsSqlServerServer(environment: ClaimsDatabaseEnvironment = process.env): string {
  return environment.CLAIMS_SQLSERVER_SERVER?.trim() || 'localhost';
}

export function claimsSqlServerDriver(environment: ClaimsDatabaseEnvironment = process.env): string {
  return environment.CLAIMS_SQLSERVER_DRIVER?.trim() || 'ODBC Driver 18 for SQL Server';
}

export function resolveClaimsMigrationTarget(
  requested: string | undefined,
  environment: ClaimsDatabaseEnvironment = process.env,
) {
  if (requested !== 'test' && requested !== 'production') {
    throw new Error('用法：npm run claims:migrate -- test|production');
  }
  const selected = resolveClaimsDataEnvironment(environment);
  if (requested !== selected.environment) {
    throw new Error(`当前配置选择了 ${selected.environment} 环境，拒绝迁移 ${requested} 数据库。`);
  }
  const expectedDatabase = requested === 'test' ? 'TRM_Claims_Test' : 'TRM_Claims_Production';
  const database = environment[`CLAIMS_${requested.toUpperCase()}_SQLSERVER_DATABASE`]?.trim() || expectedDatabase;
  if (database !== expectedDatabase) throw new Error(`拒绝迁移非项目数据库；${requested} 必须为 ${expectedDatabase}。`);
  return { ...selected, database };
}
