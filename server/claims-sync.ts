import { createHash } from 'node:crypto';
import type { ImportAudit, ImportInput } from './claims-store.js';

function offsetDate(value: string, days: number) {
  return new Date(Date.parse(`${value}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

export function normalizeClaimsSyncStartTime(value: string): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$/.exec(value.trim());
  if (!match) return undefined;
  const [, year, month, day, hour = '00', minute = '00', second = '00'] = match;
  const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)));
  if (parsed.getUTCFullYear() !== Number(year) || parsed.getUTCMonth() !== Number(month) - 1
    || parsed.getUTCDate() !== Number(day) || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return undefined;
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

export function closedClaimsSyncBoundaries(start: string, endExclusive: string) {
  return [-365, -180, -90, -30, -7]
    .map(days => offsetDate(endExclusive, days))
    .filter(value => value > start && value < endExclusive);
}

export function normalizedClaimsDigest(rows: ImportInput['rows'], endExclusive?: string) {
  const canonical = rows.map(({ sourceRow: _sourceRow, closedWindowStart: _windowStart, closedWindowEndExclusive: _windowEnd, ...row }) => row)
    .sort((left, right) => left.sourceId.localeCompare(right.sourceId));
  return createHash('sha256').update(JSON.stringify({ endExclusive, rows: canonical })).digest('hex');
}

export type ClaimsReviewSource = {
  source_row: number;
  source_id: string;
  source_data: Record<string, unknown> | string;
  issues: string[] | string;
  province_code: string | null;
  city_code: string | null;
  district_code: string | null;
  claim_type: string | null;
};
export type ClaimsReviewDecision = { source_row: number; issue_index: number; resolution: 'location' | 'type' | 'unresolved'; reviewer: string; change_reference: string };

export function inheritReviewedMappings(
  rows: ImportInput['rows'],
  sourceRows: ClaimsReviewSource[],
  decisions: ClaimsReviewDecision[],
  batchVersion: string,
) {
  const rowBySourceId = new Map(rows.map(row => [row.sourceId, row]));
  const decisionsByIssue = new Map<string, ClaimsReviewDecision>();
  for (const decision of decisions) decisionsByIssue.set(`${decision.source_row}:${decision.issue_index}`, decision);
  for (const source of sourceRows) {
    const row = rowBySourceId.get(source.source_id);
    if (!row) continue;
    const sourceData = typeof source.source_data === 'string' ? JSON.parse(source.source_data) as Record<string, unknown> : source.source_data;
    const issues = typeof source.issues === 'string' ? JSON.parse(source.issues) as string[] : source.issues;
    let locationDecision: ClaimsReviewDecision | undefined;
    let typeDecision: ClaimsReviewDecision | undefined;
    issues.forEach((_issue, issueIndex) => {
      const decision = decisionsByIssue.get(`${source.source_row}:${issueIndex}`);
      if (decision?.resolution === 'location') locationDecision = decision;
      if (decision?.resolution === 'type') typeDecision = decision;
    });
    const previousInheritance = sourceData.reviewInheritance as NonNullable<ImportInput['rows'][number]['reviewInheritance']> | undefined;
    const inherited: NonNullable<ImportInput['rows'][number]['reviewInheritance']> = {
      batchVersion: previousInheritance?.batchVersion || batchVersion,
    };
    if (sourceData.locationRaw === row.locationRaw && typeof sourceData.approvedLocationCode === 'string'
      && previousInheritance?.locationReviewer && previousInheritance.locationChangeReference) {
      row.approvedLocationCode = sourceData.approvedLocationCode;
      inherited.locationReviewer = previousInheritance.locationReviewer;
      inherited.locationChangeReference = previousInheritance.locationChangeReference;
    } else if (locationDecision && sourceData.locationRaw === row.locationRaw) {
      const code = source.district_code || source.city_code || source.province_code;
      if (code) {
        row.approvedLocationCode = code;
        inherited.locationReviewer = locationDecision.reviewer;
        inherited.locationChangeReference = locationDecision.change_reference;
      }
    }
    if (sourceData.typeRaw === row.typeRaw && typeof sourceData.approvedType === 'string'
      && previousInheritance?.typeReviewer && previousInheritance.typeChangeReference) {
      row.approvedType = sourceData.approvedType;
      inherited.typeReviewer = previousInheritance.typeReviewer;
      inherited.typeChangeReference = previousInheritance.typeChangeReference;
    } else if (typeDecision && sourceData.typeRaw === row.typeRaw && source.claim_type) {
      row.approvedType = source.claim_type;
      inherited.typeReviewer = typeDecision.reviewer;
      inherited.typeChangeReference = typeDecision.change_reference;
    }
    if (inherited.locationReviewer || inherited.typeReviewer) row.reviewInheritance = inherited;
  }
  return rows;
}

export type ClaimsSyncHoldReason = 'empty_response' | 'unresolved_data' | 'reconciliation_failed';

export function claimsSyncHoldReason(audit: ImportAudit, unsafeUnresolvedIssueCount = 0): ClaimsSyncHoldReason | undefined {
  if (audit.inputCount < 1 || audit.includedCount < 1) return 'empty_response';
  if (audit.inputCount !== audit.includedCount + audit.excludedCount
    || audit.sourcePaidFen !== audit.includedPaidFen + audit.excludedPaidFen) return 'reconciliation_failed';
  if (unsafeUnresolvedIssueCount > 0) return 'unresolved_data';
  return undefined;
}
