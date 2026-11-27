import '../server/load-local-env.js';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { registry } from '../server/data.js';
import { importClaims } from '../server/claims-store.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';
import { resolveClaimsDataEnvironment } from '../server/claims-database-config.js';

const source = process.argv[2];
if (!source || !existsSync(source)) throw new Error('用法：npm run claims:stage -- <XLS 文件绝对路径>');
if (resolveClaimsDataEnvironment().environment !== 'test') {
  throw new Error('表格导入仅限 SQL Server 测试环境；生产理赔数据必须由获批的正式来源连接器导入。');
}
const bundled = path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
const python = process.env.CLAIMS_PYTHON || (existsSync(bundled) ? bundled : 'python');
const extracted = spawnSync(python, ['scripts/extract-claims.py', path.resolve(source)], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (extracted.status !== 0) throw new Error(extracted.stderr.trim() || 'Excel 解析失败；请安装 scripts/claims-requirements.txt 并设置 CLAIMS_PYTHON');
const database = await openSqlServerClaimsDb('importer');
try {
  const audit = await importClaims(database, JSON.parse(extracted.stdout), registry, { activate: false });
  const issues = await database.query<{ count: string }>(`SELECT CONVERT(varchar(30),COUNT_BIG(DISTINCT source_row)) AS count
    FROM dbo.claim_source_record CROSS APPLY OPENJSON(issues_json) WHERE batch_id=$1`, [audit.version]);
  console.log(JSON.stringify({ version: audit.version, inputCount: audit.inputCount, includedCount: audit.includedCount,
    excludedCount: audit.excludedCount, issueCount: Number(issues.rows[0]?.count || 0), importedAt: audit.importedAt }, null, 2));
  console.log('批次仅写入待复核区，未切换线上版本。复核通过后使用 npm run claims:release 激活。');
} finally { await database.close(); }
