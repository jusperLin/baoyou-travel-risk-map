import { createHash } from 'node:crypto';

export type ReviewResolution = 'location' | 'type' | 'unresolved';
export type IssueDecision = { issue_key: string | null; resolution: ReviewResolution };

export function validateIssueResolution(issue: string, resolution: ReviewResolution): void {
  if (resolution === 'location' && !/(地点|地区|行政区划|地名)/.test(issue)) throw new Error('该问题不是地点问题，不能执行地域修正。');
  if (resolution === 'type' && !issue.includes('案件类型')) throw new Error('该问题不是案件类型问题，不能执行类型修正。');
}

export function stableIssueKey(batchId: string, sourceRow: number, issues: string[], index: number): string {
  const issue = issues[index];
  if (issue === undefined) throw new Error('问题序号无效。');
  const occurrence = issues.slice(0, index).filter(value => value === issue).length;
  return createHash('sha256').update(`claim-issue-v1\0${batchId}\0${sourceRow}\0${issue}\0${occurrence}`).digest('hex');
}

export function unresolvedIssueIndexes(batchId: string, sourceRow: number, issues: string[], decisions: IssueDecision[]): number[] {
  const latest = new Map<string, ReviewResolution>();
  for (const decision of decisions) if (decision.issue_key) latest.set(decision.issue_key, decision.resolution);
  return issues.flatMap((_, index) => {
    const resolution = latest.get(stableIssueKey(batchId, sourceRow, issues, index));
    return resolution === 'location' || resolution === 'type' ? [] : [index];
  });
}
