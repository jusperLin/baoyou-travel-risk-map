import { readFileSync } from 'node:fs';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import type { PGlite } from '@electric-sql/pglite';

type Queryable = {
  query<T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
};
export type ClaimsDatabase = Queryable & {
  pool: Pool;
  transaction<T>(callback: (transaction: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

function transactionalClient(client: PoolClient): Queryable {
  return { query: async <T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) => client.query<T>(sql, params) };
}

export async function openPostgresClaimsDb(connectionString: string, poolSize = 5): Promise<ClaimsDatabase> {
  if (!/^postgres(?:ql)?:\/\//i.test(connectionString)) throw new Error('DATABASE_URL 必须使用 PostgreSQL。');
  if (!Number.isInteger(poolSize) || poolSize < 1 || poolSize > 20) throw new Error('DATABASE_POOL_SIZE 必须是 1 至 20 的整数。');
  const pool = new Pool({ connectionString, max: poolSize, application_name: 'travel-risk-claims', ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 5000 });
  try { await pool.query('SELECT 1'); } catch (error) { await pool.end(); throw error; }
  const database: ClaimsDatabase = {
    pool,
    query: async <T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) => pool.query<T>(sql, params),
    transaction: async callback => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await callback(transactionalClient(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    },
    close: () => pool.end(),
  };
  return database;
}

export async function initializePostgresClaimsDb(database: ClaimsDatabase): Promise<void> {
  const schema = readFileSync(new URL('./claims-schema.sql', import.meta.url), 'utf8');
  await database.query(schema);
}

export function asPGliteCompatible(database: ClaimsDatabase): PGlite {
  return database as unknown as PGlite;
}
