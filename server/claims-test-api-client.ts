export type ClaimsTestApiEnvironment = Record<string, string | undefined>;
export type ClaimsTestApiFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
export type ClaimsApiClientOptions = {
  baseUrl: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  allowHttp?: boolean;
  transportApprovalEnv?: string;
};

const API_BASE_URL = 'http://agw-admin-test.51baoy.com';
const TOKEN_PATH = '/byw-aut/system/oauth2/token';
const CLAIMS_PATH = '/ins-v3s/api/claimsapi/Claims/GetTravelRiskMapClaims';
const REQUEST_TIMEOUT_MS = 15_000;

function required(environment: ClaimsTestApiEnvironment, key: string): string {
  const value = environment[key]?.trim();
  if (!value) throw new Error(`缺少必需环境变量 ${key}。`);
  return value;
}

function validDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(parsed.valueOf())
    && parsed.toISOString().slice(0, 10) === value;
}

function validQueryTime(value: string): boolean {
  if (validDate(value)) return true;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second] = match;
  const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)));
  return parsed.getUTCFullYear() === Number(year) && parsed.getUTCMonth() === Number(month) - 1
    && parsed.getUTCDate() === Number(day) && Number(hour) <= 23 && Number(minute) <= 59 && Number(second) <= 59;
}

function queryTime(value: string): string {
  if (!validQueryTime(value)) throw new Error('结案查询时间必须是有效日期或 yyyy-MM-dd HH:mm:ss，且结束时间晚于开始时间。');
  return validDate(value) ? `${value} 00:00:00` : value;
}

export function splitClosedClaimsRange(start: string, end: string, maxDays = 30, boundaries: string[] = []): { start: string; end: string }[] {
  if (!validDate(start) || !validDate(end) || start >= end || !Number.isInteger(maxDays) || maxDays < 1) {
    throw new Error('结案查询日期范围或分段天数无效。');
  }
  const cuts = [...new Set(boundaries)].map(value => {
    if (!validDate(value) || value < start || value > end) throw new Error('结案查询分段边界无效。');
    return new Date(`${value}T00:00:00Z`).valueOf();
  }).sort((a, b) => a - b);
  const windows: { start: string; end: string }[] = [];
  const finish = new Date(`${end}T00:00:00Z`);
  let cursor = new Date(`${start}T00:00:00Z`);
  while (cursor < finish) {
    const next = new Date(cursor);
    next.setUTCDate(next.getUTCDate() + maxDays);
    const nextCut = cuts.find(cut => cut > cursor.valueOf());
    if (nextCut !== undefined && nextCut < next.valueOf()) next.setTime(nextCut);
    if (next > finish) next.setTime(finish.getTime());
    const windowStart = cursor.toISOString().slice(0, 10);
    const windowEnd = next.toISOString().slice(0, 10);
    windows.push({ start: windowStart, end: windowEnd });
    cursor = next;
  }
  return windows;
}

export function createClaimsApiClient(
  environment: ClaimsTestApiEnvironment = process.env,
  request: ClaimsTestApiFetch = fetch,
  options: ClaimsApiClientOptions,
) {
  let cachedToken: { value: string; refreshAt: number } | undefined;
  const baseUrl = new URL(options.baseUrl);

  function assertTransportAllowed(): void {
    if (baseUrl.protocol !== 'https:' && !(options.allowHttp && options.transportApprovalEnv && environment[options.transportApprovalEnv]?.trim())) {
      throw new Error(`API 必须使用 HTTPS；测试 HTTP 例外需启用 CLAIMS_TEST_ALLOW_HTTP 并提供 ${options.transportApprovalEnv || '传输批准编号'}。`);
    }
  }

  async function send(url: URL, init: RequestInit): Promise<Response> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await request(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        if (response.status < 500 || attempt === 2) return response;
      } catch {
        if (attempt === 2) throw new Error('理赔 API 网络请求失败或超时；凭据及请求 URL 已省略。');
      }
      await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt)));
    }
    throw new Error('理赔 API 网络请求失败或超时；凭据及请求 URL 已省略。');
  }

  async function readJson(response: Response, label: string): Promise<Record<string, unknown>> {
    if (!response.ok) throw new Error(`${label} HTTP 请求失败（状态码 ${response.status}）。`);
    try {
      const value: unknown = await response.json();
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid');
      return value as Record<string, unknown>;
    } catch {
      throw new Error(`${label}响应不是有效 JSON。`);
    }
  }

  async function accessToken(forceRefresh = false): Promise<string> {
    assertTransportAllowed();
    if (!forceRefresh && cachedToken && Date.now() < cachedToken.refreshAt) return cachedToken.value;

    const url = new URL(TOKEN_PATH, baseUrl);
    url.search = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: required(environment, options.clientIdEnv),
      client_secret: required(environment, options.clientSecretEnv),
    }).toString();
    const response = await send(url, { method: 'POST', headers: { Accept: 'application/json' } });
    const body = await readJson(response, '令牌接口');
    const data = body.OData;
    if (body.IsSuccess !== true || !data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error(`理赔测试接口获取令牌失败（MsgCode ${String(body.MsgCode ?? 'unknown')}）。`);
    }
    const token = (data as Record<string, unknown>).access_token;
    const expiresIn = (data as Record<string, unknown>).expires_in;
    if (typeof token !== 'string' || !token || typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new Error('理赔测试接口令牌响应缺少有效 access_token 或 expires_in。');
    }
    const refreshSkew = Math.min(60, expiresIn / 10) * 1000;
    cachedToken = { value: token, refreshAt: Date.now() + Math.max(0, expiresIn * 1000 - refreshSkew) };
    return token;
  }

  return {
    async fetchClosedClaims(start: string, end: string): Promise<{ body: unknown; rawBody: string }> {
      const startTime = queryTime(start);
      const endTime = queryTime(end);
      if (startTime >= endTime) throw new Error('结案查询时间必须是有效日期或 yyyy-MM-dd HH:mm:ss，且结束时间晚于开始时间。');
      assertTransportAllowed();
      const url = new URL(CLAIMS_PATH, baseUrl);
      url.search = new URLSearchParams({
        StartTime: startTime,
        EndTime: endTime,
      }).toString();

      let response = await send(url, { method: 'GET', headers: { Accept: 'application/json', Token: `Bearer ${await accessToken()}` } });
      if (response.status === 401) {
        response = await send(url, { method: 'GET', headers: { Accept: 'application/json', Token: `Bearer ${await accessToken(true)}` } });
      }
      if (!response.ok) throw new Error(`理赔数据接口 HTTP 请求失败（状态码 ${response.status}）。`);
      const rawBody = await response.text();
      try {
        return { body: JSON.parse(rawBody) as unknown, rawBody };
      } catch {
        throw new Error('理赔数据接口响应不是有效 JSON。');
      }
    },
  };
}

export function createClaimsTestApiClient(
  environment: ClaimsTestApiEnvironment = process.env,
  request: ClaimsTestApiFetch = fetch,
) {
  return createClaimsApiClient(environment, request, {
    baseUrl: environment.CLAIMS_TEST_API_BASE_URL?.trim() || API_BASE_URL,
    clientIdEnv: 'CLAIMS_TEST_API_CLIENT_ID',
    clientSecretEnv: 'CLAIMS_TEST_API_CLIENT_SECRET',
    allowHttp: environment.CLAIMS_TEST_ALLOW_HTTP === 'true',
    transportApprovalEnv: 'CLAIMS_TEST_TRANSPORT_APPROVAL_REF',
  });
}
