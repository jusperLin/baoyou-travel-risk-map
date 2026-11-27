import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

function processIsRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

export function acquireClaimsSyncLock(lockPath = path.resolve('data/private/claims-sync.lock')) {
  mkdirSync(path.dirname(lockPath), { recursive: true });
  const token = randomUUID();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let descriptor: number;
    try {
      descriptor = openSync(lockPath, 'wx', 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      let pid = 0;
      try { pid = Number(readFileSync(lockPath, 'utf8').split('\n', 1)[0]); } catch { /* Recover a partially written or stale lock below. */ }
      if (Number.isSafeInteger(pid) && pid > 0 && processIsRunning(pid)) throw new Error('另一项本机理赔同步仍在运行，本次任务未启动。');
      try { unlinkSync(lockPath); } catch { throw new Error('理赔同步锁无法恢复，请检查 data/private/claims-sync.lock。'); }
      continue;
    }
    writeFileSync(descriptor, `${process.pid}\n${token}\n`, 'utf8');
    return () => {
      closeSync(descriptor);
      try {
        if (readFileSync(lockPath, 'utf8').split('\n')[1] === token) unlinkSync(lockPath);
      } catch { /* A missing lock is already released. */ }
    };
  }
  throw new Error('无法获取本机理赔同步锁。');
}
