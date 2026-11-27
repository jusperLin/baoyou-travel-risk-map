import '../server/load-local-env.js';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openSqlServerClaimsDb } from '../server/sqlserver-claims-db.js';
import { registry } from '../server/data.js';
import { createLocationResolver } from '../server/locations.js';
import { stableIssueKey, unresolvedIssueIndexes, type IssueDecision } from '../server/review-issues.js';

const version = process.argv[2];
if (!version || !/^[a-f0-9]{64}$/.test(version)) throw new Error('用法：npm run claims:review -- <批次版本>');
const database = await openSqlServerClaimsDb('reviewer');
try {
  const result = await database.query<{ source_row: number; source_id: string; source_data: Record<string, unknown>; issues: string[] | string }>(
    `SELECT source_row, source_id, source_data_json AS source_data, issues_json AS issues
       FROM dbo.claim_source_record
      WHERE batch_id = $1 AND issues_json <> N'[]'
      ORDER BY source_row`,
    [version],
  );
  const decisionResult = await database.query<IssueDecision & { batch_id: string; source_row: number }>(
    'SELECT batch_id, source_row, issue_key, resolution FROM dbo.claim_review_decision WHERE batch_id = $1 ORDER BY id', [version],
  );
  const decisionsByRow = new Map<number, IssueDecision[]>();
  for (const decision of decisionResult.rows) decisionsByRow.set(decision.source_row, [...(decisionsByRow.get(decision.source_row) || []), decision]);
  const resolve = createLocationResolver(registry);
  const decisions = result.rows.flatMap(row => {
    const issues = typeof row.issues === 'string' ? JSON.parse(row.issues) as string[] : row.issues;
    return unresolvedIssueIndexes(version, row.source_row, issues, decisionsByRow.get(row.source_row) || []).map(issueIndex => {
      const issue = issues[issueIndex];
      return { sourceRow: row.source_row, sourceId: row.source_id, issueIndex, issue,
        issueKey: stableIssueKey(version, row.source_row, issues, issueIndex),
        suggestedLocation: resolve(String(row.source_data.locationRaw || ''), typeof row.source_data.adcode === 'string' ? row.source_data.adcode : undefined),
        type: String(row.source_data.typeRaw || ''),
      };
    });
  });
  const directory = path.resolve('data/private/review');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch { /* Windows ACLs are managed by the deployment host. */ }
  const output = path.join(directory, `${version}.json`);
  writeFileSync(output, JSON.stringify({ version, reviewedExportedAt: new Date().toISOString(), unresolvedIssueCount: decisions.length, unresolvedRowCount: new Set(decisions.map(issue => issue.sourceRow)).size, decisions }, null, 2), { mode: 0o600 });
  try { chmodSync(output, 0o600); } catch { /* Windows ACLs are managed by the deployment host. */ }
  console.log(JSON.stringify({ version, unresolvedRows: new Set(decisions.map(issue => issue.sourceRow)).size, unresolvedIssues: decisions.length, privateReviewFile: output }, null, 2));
} finally { await database.close(); }
