import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';

const configuredFile = process.env.CLAIMS_ENV_FILE?.trim();
if (configuredFile) {
  if (!isAbsolute(configuredFile) || !existsSync(configuredFile)) throw new Error('CLAIMS_ENV_FILE 必须指向存在的绝对路径秘密文件。');
  loadEnvFile(configuredFile);
} else {
  for (const name of ['.env.claims.local', '.env.local', '.env']) {
    const file = resolve(process.cwd(), name);
    if (existsSync(file)) loadEnvFile(file);
  }
}
