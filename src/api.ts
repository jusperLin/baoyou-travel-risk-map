import { useEffect, useState } from 'react';
import type { ClaimType, DatasetInfo, Registry, RegionStat, Summary as BaseSummary } from '../shared/types';
export type { ConsularSafetyFeed } from '../shared/types';
export type ProductFeatures = { claimsDetails: boolean; weather: boolean; amountMetric: boolean };
export type Meta = Registry & {
  claimTypes: ClaimType[]; today: string; latestDate: string; dataset?: DatasetInfo;
  mode?: 'demo' | 'pilot' | 'commercial'; publicTestData?: boolean; features?: ProductFeatures;
  dataInfo?: { version: string; registryVersion?: string; importedAt: string; earliestDate: string; dateBasis: 'reported' | 'closed' | 'occurred'; amountBasis: 'claim-money' | 'source-unconfirmed' | 'source-approved'; amountCurrency?: string; amountUnit?: string; amountDefinition?: string };
  coverage?: { includedCount: number | null; locatedCount: number | null; unknownLocationCount: number | null; unknownTypeCount: number | null; unresolvedIssueRecords: number | null; locationCoverageRate: number | null; unresolvedAcknowledged: boolean | null };
};
export type Summary = Omit<BaseSummary, 'regions' | 'totalCount' | 'totalPaidFen' | 'unallocatedCount' | 'unallocatedPaidFen' | 'disclosure'> & {
  regions: (Omit<RegionStat, 'count' | 'paidFen'> & { count: number | null; paidFen?: number; suppressed?: boolean })[];
  totalCount: number | null; totalPaidFen?: number;
  unallocatedCount?: number | null; unallocatedPaidFen?: number;
  disclosure?: { totalCountSuppressed?: boolean; amounts?: 'available' | 'withheld' };
};

class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function shanghaiDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

// All data access lives here. Replace the demo BFF endpoints with existing company adapters later.
export async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const [pathname, search = ''] = path.split('?');
  const params = new URLSearchParams(search);
  if (!params.has('clientDate')) params.set('clientDate', shanghaiDate());
  const response = await fetch(`/api/v1/${pathname}?${params}`, { credentials: 'same-origin', signal });
  if (response.status === 401) throw new ApiRequestError('登录状态已失效，请重新登录保游网。', response.status);
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiRequestError(data?.error || '数据加载失败，请稍后重试。', response.status);
  }
  return response.json();
}
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [failureStatus, setFailureStatus] = useState<number>();
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!path) { setData(undefined); setError(''); setLoading(false); return; }
    const controller = new AbortController();
    // Keep the previous response while the next scope is loading. Map navigation
    // can then keep rendering the current view during its camera transition.
    setLoading(true); setError(''); setFailureStatus(undefined);
    request<T>(path, controller.signal).then(data => { setData(data); setFailureStatus(undefined); }).catch(error => {
      if (!controller.signal.aborted) {
        setError(error.message);
        setFailureStatus(error instanceof ApiRequestError ? error.status : 0);
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path, revision]);
  return { data, error, failureStatus, loading, retry: () => setRevision(v => v + 1) };
}
export function queryString(params: Record<string, string | number | undefined>) {
  return new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)])).toString();
}
export function money(fen: number, compact = true) {
  const yuan = fen / 100;
  if (compact && yuan >= 1e8) return `${(yuan / 1e8).toFixed(2)} 亿`;
  if (compact && yuan >= 1e4) return `${(yuan / 1e4).toFixed(2)} 万`;
  return yuan.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function dateOffset(value: string, offset: number) {
  return new Date(Date.parse(`${value}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
}
export function shortName(name: string) { return name.replace(/壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省$|市$/g, ''); }
