import '../server/load-local-env.js';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { registry } from '../server/data.js';
import { importClaims, openClaimsDb } from '../server/claims-store.js';

const source = process.argv[2];
if (!source || !existsSync(source)) throw new Error('用法：npm run claims:import -- <XLS 文件绝对路径>');
const bundled = path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
const python = process.env.CLAIMS_PYTHON || (existsSync(bundled) ? bundled : 'python');
const extracted = spawnSync(python, ['scripts/extract-claims.py', path.resolve(source)], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (extracted.status !== 0) throw new Error(extracted.stderr.trim() || 'Excel 解析失败；请安装 scripts/claims-requirements.txt 并设置 CLAIMS_PYTHON');
const db = await openClaimsDb();
try {
  const audit = await importClaims(db, JSON.parse(extracted.stdout), registry);
  mkdirSync('data/private', { recursive: true });
  writeFileSync('data/private/import-audit.json', JSON.stringify(audit, null, 2));
  const { issues, ...summary } = audit;
  console.log(JSON.stringify(summary, null, 2));
  console.log('逐行异常保存在 data/private/import-audit.json；启动本地验证请运行 npm run dev:claims。');
} finally { await db.close(); }
