import '../server/load-local-env.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';

const database = await openSqlServerClaimsDb('admin', 'master');
try {
  const result = await database.query<{ server_name: string; login_name: string; database_name: string; edition: string; product_version: string; is_sysadmin: boolean; contained_authentication: number }>(
    `SELECT CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) AS server_name,SUSER_SNAME() AS login_name,DB_NAME() AS database_name,
      CONVERT(nvarchar(128),SERVERPROPERTY('Edition')) AS edition,CONVERT(nvarchar(30),SERVERPROPERTY('ProductVersion')) AS product_version,
      CONVERT(bit,IS_SRVROLEMEMBER('sysadmin')) AS is_sysadmin,
      (SELECT CONVERT(int,value_in_use) FROM sys.configurations WHERE name=N'contained database authentication') AS contained_authentication`,
  );
  console.log(JSON.stringify(result.rows[0], null, 2));
} finally {
  await database.close();
}
