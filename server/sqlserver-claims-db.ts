import sql from 'mssql/msnodesqlv8.js';
import type { ConnectionPool, IResult, Transaction } from 'mssql';
import { claimsDatabaseConfig, claimsSqlServerDriver, claimsSqlServerServer, type ClaimsDatabaseRole } from './claims-database-config.js';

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

function createQuery(pool: ConnectionPool, transaction?: Transaction): ClaimsQueryable['query'] {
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
  const odbc = (value: string) => `{${value.replace(/}/g, '}}')}}`;
  const connectionString = [
    `Driver=${odbc(driver)}`,
    `Server=${odbc(server === 'localhost' || server === '.' ? 'lpc:localhost' : server.replace(/[;{}]/g, ''))}`,
    `Database=${odbc(databaseOverride || config.database)}`,
    config.trustedConnection ? 'Trusted_Connection=Yes' : `UID=${odbc(config.user || '')};PWD=${odbc(config.password || '')}`,
    `Encrypt=${config.encrypt ? 'Yes' : 'No'}`,
    `TrustServerCertificate=${config.trustServerCertificate ? 'Yes' : 'No'}`,
  ].join(';') + ';';
  const poolConfig = { connectionString, driver, connectionTimeout: config.connectionTimeout,
    requestTimeout: config.requestTimeout, pool: config.pool } as unknown as sql.config;
  const pool = await new sql.ConnectionPool(poolConfig).connect();
  const query = createQuery(pool);
  try { await query('SELECT 1 AS connected'); }
  catch (error) { await pool.close(); throw error; }
  return {
    dialect: 'sqlserver',
    pool,
    query,
    transaction: async callback => {
      const transaction = new sql.Transaction(pool);
      await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
      try {
        const result = await callback({ query: createQuery(pool, transaction) });
        await transaction.commit();
        return result;
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    },
    close: () => pool.close(),
  };
}
