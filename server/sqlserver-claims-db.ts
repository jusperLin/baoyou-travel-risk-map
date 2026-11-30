import tediousSql from 'mssql';
import type { config as MssqlConfig, ConnectionPool, IResult, Transaction } from 'mssql';
import { claimsDatabaseConfig, claimsSqlServerDriver, claimsSqlServerServer, type ClaimsDatabaseRole } from './claims-database-config.js';

export type ClaimsSqlServerConnectionMode = 'tedious' | 'msnodesqlv8';

export type ClaimsQueryResult<T> = { rows: T[]; rowCount: number };
export type ClaimsQueryable = {
  query<T = Record<string, unknown>>(statement: string, parameters?: unknown[]): Promise<ClaimsQueryResult<T>>;
};
export type SqlServerClaimsDatabase = ClaimsQueryable & {
  dialect: 'sqlserver';
  pool: ConnectionPool;
  transaction<T>(callback: (transaction: ClaimsQueryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

export function claimsSqlServerConnectionMode(trustedConnection: boolean): ClaimsSqlServerConnectionMode {
  return trustedConnection ? 'msnodesqlv8' : 'tedious';
}

export function claimsSqlServerEndpoint(value: string) {
  const configured = value.trim().replace(/^tcp:/i, '');
  const separator = configured.lastIndexOf(',');
  const rawServer = (separator < 0 ? configured : configured.slice(0, separator)).trim();
  const rawPort = separator < 0 ? '1433' : configured.slice(separator + 1).trim();
  const server = rawServer.startsWith('[') && rawServer.endsWith(']')
    ? rawServer.slice(1, -1)
    : rawServer;
  const port = Number(rawPort);
  if (!server || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SQL Server 地址或端口无效。');
  }
  return { server, port };
}

function normalizeRow<T>(row: Record<string, unknown>): T {
  const result = { ...row };
  for (const key of ['audit_json', 'source_data_json', 'issues_json', 'public_record_json']) {
    const value = result[key];
    if (typeof value === 'string') result[key.replace(/_json$/, '')] = JSON.parse(value);
    delete result[key];
  }
  for (const key of ['audit', 'source_data', 'issues', 'public_record']) {
    const value = result[key];
    if (typeof value === 'string') result[key] = JSON.parse(value);
  }
  return result as T;
}

function createQuery(sql: typeof tediousSql, pool: ConnectionPool, transaction?: Transaction): ClaimsQueryable['query'] {
  return async <T>(statement: string, parameters: unknown[] = []) => {
    const request = transaction ? new sql.Request(transaction) : pool.request();
    for (let index = 0; index < parameters.length; index += 1) request.input(`claims_param_${index + 1}`, parameters[index] as never);
    const result = await request.query<T>(statement.replace(/\$(\d+)/g, '@claims_param_$1')) as IResult<T>;
    return { rows: (result.recordset || []).map(row => normalizeRow<T>(row as Record<string, unknown>)), rowCount: result.rowsAffected.reduce((sum, count) => sum + count, 0) };
  };
}

export async function openSqlServerClaimsDb(role: ClaimsDatabaseRole, databaseOverride?: string): Promise<SqlServerClaimsDatabase> {
  const config = claimsDatabaseConfig(role);
  const server = claimsSqlServerServer();
  const driver = claimsSqlServerDriver();
  const connectionMode = claimsSqlServerConnectionMode(config.trustedConnection);
  const database = databaseOverride || config.database;
  let sql: typeof tediousSql = tediousSql;
  let pool: ConnectionPool | undefined;
  try {
    if (config.trustedConnection) {
      if (process.platform !== 'win32') throw new Error('Windows 集成认证仅支持 Windows 主机。');
      sql = (await import('mssql/msnodesqlv8.js')).default as typeof tediousSql;
      const odbc = (value: string) => `{${value.replace(/}/g, '}}')}}`;
      const connectionString = [
        `Driver=${odbc(driver)}`,
        `Server=${odbc(server === 'localhost' || server === '.' ? 'lpc:localhost' : server.replace(/[;{}]/g, ''))}`,
        `Database=${odbc(database)}`,
        'Trusted_Connection=Yes',
        `Encrypt=${config.encrypt ? 'Yes' : 'No'}`,
        `TrustServerCertificate=${config.trustServerCertificate ? 'Yes' : 'No'}`,
      ].join(';') + ';';
      const poolConfig = { connectionString, driver, connectionTimeout: config.connectionTimeout,
        requestTimeout: config.requestTimeout, pool: config.pool } as unknown as MssqlConfig;
      pool = new sql.ConnectionPool(poolConfig);
      await pool.connect();
    } else {
      const endpoint = claimsSqlServerEndpoint(server);
      const poolConfig: MssqlConfig = {
        server: endpoint.server,
        port: endpoint.port,
        database,
        user: config.user,
        password: config.password,
        connectionTimeout: config.connectionTimeout,
        requestTimeout: config.requestTimeout,
        pool: config.pool,
        options: { encrypt: config.encrypt, trustServerCertificate: config.trustServerCertificate },
      };
      pool = new sql.ConnectionPool(poolConfig);
      await pool.connect();
    }
    const query = createQuery(sql, pool);
    await query('SELECT 1 AS connected');
    return {
      dialect: 'sqlserver',
      pool,
      query,
      transaction: async callback => {
        const transaction = new sql.Transaction(pool!);
        await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
        try {
          const result = await callback({ query: createQuery(sql, pool!, transaction) });
          await transaction.commit();
          return result;
        } catch (error) {
          await transaction.rollback();
          throw error;
        }
      },
      close: () => pool!.close(),
    };
  } catch (error) {
    if (pool) await pool.close().catch(() => {});
    throw error;
  }
}
