import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export type ClaimsSyncEvent = {
  runId: string;
  status: 'published' | 'unchanged' | 'held' | 'failed';
  code: string;
  version?: string;
  inputCount?: number;
  includedCount?: number;
  excludedCount?: number;
  removedSourceCount?: number;
};

export function writeClaimsSyncEvent(
  event: ClaimsSyncEvent,
  options: { directory?: string; eventWriter?: (message: string, status: ClaimsSyncEvent['status']) => boolean } = {},
) {
  const directory = options.directory || path.resolve('data/private/claims-sync');
  mkdirSync(directory, { recursive: true });
  const eventLogPath = path.join(directory, 'events.jsonl');
  const record = { ...event, at: new Date().toISOString() };
  appendFileSync(eventLogPath, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
  const alert = event.status === 'held' || event.status === 'failed';
  const message = `Claims sync ${event.status}; code=${event.code}; run=${event.runId}; batch=${event.version || 'none'}`;
  const eventLogWritten = alert && (options.eventWriter || writeWindowsEvent)(message, event.status);
  return { eventLogPath, eventLogWritten };
}

function writeWindowsEvent(message: string, status: ClaimsSyncEvent['status']) {
  if (process.platform !== 'win32') return false;
  const result = spawnSync('eventcreate.exe', [
    '/L', 'APPLICATION', '/T', status === 'failed' ? 'ERROR' : 'WARNING', '/ID', status === 'failed' ? '101' : '100',
    '/SO', 'TravelRiskClaimsSync', '/D', message,
  ], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  return result.status === 0;
}
