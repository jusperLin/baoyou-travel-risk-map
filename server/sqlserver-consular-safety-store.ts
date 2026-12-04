import { createHash } from 'node:crypto';
import { emptyConsularSafetyState, parseConsularSafetyState, type StoredState } from './consular-safety.js';
import type { SqlServerClaimsDatabase } from './sqlserver-claims-db.js';

export async function loadConsularSafetyState(database: SqlServerClaimsDatabase): Promise<StoredState> {
  const result = await database.query<{ payload_json: string }>('SELECT payload_json FROM dbo.consular_sync_state WHERE id=1');
  if (!result.rows.length) return emptyConsularSafetyState();
  return parseConsularSafetyState(JSON.parse(result.rows[0].payload_json));
}

export async function saveConsularSafetyState(database: SqlServerClaimsDatabase, state: StoredState) {
  const payload = JSON.stringify(state);
  const digest = createHash('sha256').update(payload).digest('hex');
  await database.transaction(async transaction => {
    const updated = await transaction.query(
      `UPDATE dbo.consular_sync_state SET payload_json=$1, content_hash=$2, updated_at=SYSUTCDATETIME() WHERE id=1`, [payload, digest]);
    if (!updated.rowCount) await transaction.query(
      `INSERT dbo.consular_sync_state(id, payload_json, content_hash) VALUES(1, $1, $2)`, [payload, digest]);
  });
}
