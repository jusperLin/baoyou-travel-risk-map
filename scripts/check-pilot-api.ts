import '../server/load-local-env.js';
import { loadClaimsSnapshotFromDatabase } from '../server/claims-store.js';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';

const database = await openSqlServerClaimsDb('pilot_api');
try {
  await database.query('SELECT TOP(0) batch_id FROM dbo.claim_current_batch');
  await database.query('SELECT TOP(0) id,audit_json FROM dbo.claim_import_batch');
  await database.query('SELECT TOP(0) batch_id FROM dbo.claim_batch_release');
  await database.query(`SELECT TOP(0) batch_id,display_id,public_record_json,occurred_at,closed_window_start,closed_window_end_exclusive
    FROM dbo.claim_case`);
  try {
    await database.query('SELECT TOP(0) source_data_json FROM dbo.claim_source_record');
    throw new Error('pilot_api 账号意外拥有来源记录读取权限。');
  } catch (error) {
    if (error instanceof Error && error.message === 'pilot_api 账号意外拥有来源记录读取权限。') throw error;
    const sqlError = error as { number?: number };
    if (sqlError.number !== 229) throw error;
  }

  const releaser = await openSqlServerClaimsDb('releaser');
  try { await releaser.query('SELECT TOP(0) batch_id FROM dbo.claim_current_batch'); }
  finally { await releaser.close(); }

  try {
    const snapshot = await loadClaimsSnapshotFromDatabase(database, { requireReleased: true, previewLatestStaged: true });
    console.log(JSON.stringify({ status: 'ok', activeBatch: !snapshot.dataset?.previewOnly,
      stagedPreview: !!snapshot.dataset?.previewOnly, claims: snapshot.claims.length,
      claimsWithOccurredAt: snapshot.claims.filter(claim => !!claim.occurredOn).length, sourceReadDenied: true }, null, 2));
  } catch (error) {
    if (error instanceof Error && error.message === '尚无有效理赔批次，请先运行 claims:stage') {
      console.log(JSON.stringify({ status: 'ok', activeBatch: false, stagedPreview: false, sourceReadDenied: true }, null, 2));
    } else throw error;
  }
} finally { await database.close(); }
