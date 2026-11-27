import '../server/load-local-env.js';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveClaimsMigrationTarget } from '../server/claims-database-config.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';

const target = resolveClaimsMigrationTarget(process.argv[2]);
const database = await openSqlServerClaimsDb('admin');
try {
  await database.query(`IF OBJECT_ID(N'dbo.claim_schema_migration',N'U') IS NULL
    CREATE TABLE dbo.claim_schema_migration(id nvarchar(128) NOT NULL PRIMARY KEY, applied_at datetime2(3) NOT NULL DEFAULT SYSUTCDATETIME())`);
  const directory = path.resolve('server/sqlserver/migrations');
  const files = readdirSync(directory).filter(name => /^\d+_[\w-]+\.sql$/i.test(name)).sort();
  const applied = new Set((await database.query<{ id: string }>('SELECT id FROM dbo.claim_schema_migration')).rows.map(row => row.id));
  for (const file of files) {
    if (applied.has(file)) continue;
    const batches = readFileSync(path.join(directory, file), 'utf8').split(/^\s*GO\s*$/gim).map(batch => batch.trim()).filter(Boolean);
    await database.transaction(async transaction => {
      for (const batch of batches) await transaction.query(batch);
      await transaction.query('INSERT dbo.claim_schema_migration(id) VALUES($1)', [file]);
    });
    applied.add(file);
    console.log(`已应用：${file}`);
  }
  console.log(JSON.stringify({ environment: target.environment, database: target.database, migrations: files.length, pending: files.filter(file => !applied.has(file)).length }, null, 2));
} finally {
  await database.close();
}
