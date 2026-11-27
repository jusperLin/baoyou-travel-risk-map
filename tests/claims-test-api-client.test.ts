import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createClaimsApiClient, createClaimsTestApiClient, splitClosedClaimsRange } from '../server/claims-test-api-client.js';

const env = {
  CLAIMS_TEST_API_CLIENT_ID: 'test-client',
  CLAIMS_TEST_API_CLIENT_SECRET: 'not-a-real-secret',
  CLAIMS_TEST_ALLOW_HTTP: 'true',
  CLAIMS_TEST_TRANSPORT_APPROVAL_REF: 'TEST-TRANSPORT-APPROVAL',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('client blocks the documented HTTP endpoint without explicit transport approval', async () => {
  let calls = 0;
  const client = createClaimsTestApiClient({ ...env, CLAIMS_TEST_ALLOW_HTTP: '' }, async () => {
    calls += 1;
    return jsonResponse({});
  });
  await assert.rejects(client.fetchClosedClaims('2026-11-01', '2026-11-02'), /CLAIMS_TEST_ALLOW_HTTP/);
  assert.equal(calls, 0);
});

test('client follows the documented token and date-window request contract', async () => {
  const seen: { url: URL; init?: RequestInit }[] = [];
  const client = createClaimsTestApiClient(env, async (input, init) => {
    const url = new URL(input);
    seen.push({ url, init });
    if (url.pathname.endsWith('/token')) return jsonResponse({ IsSuccess: true, OData: { access_token: 'token-value', expires_in: 1799 } });
    return jsonResponse({ IsSuccess: true, OData: [], TotalCount: 0 });
  });

  const result = await client.fetchClosedClaims('2026-11-01', '2026-11-02');
  assert.equal(seen.length, 2);
  assert.equal(seen[0].init?.method, 'POST');
  assert.equal(seen[0].url.searchParams.get('grant_type'), 'client_credentials');
  assert.equal(seen[0].url.searchParams.get('client_id'), env.CLAIMS_TEST_API_CLIENT_ID);
  assert.equal(seen[0].url.searchParams.get('client_secret'), env.CLAIMS_TEST_API_CLIENT_SECRET);
  assert.equal(seen[1].url.searchParams.get('StartTime'), '2026-11-01 00:00:00');
  assert.equal(seen[1].url.searchParams.get('EndTime'), '2026-11-02 00:00:00');
  assert.equal(new Headers(seen[1].init?.headers).get('Token'), 'Bearer token-value');
  assert.deepEqual(result.body, { IsSuccess: true, OData: [], TotalCount: 0 });
});

test('client refreshes one expired token and never retries a second 401', async () => {
  let tokenCalls = 0;
  let dataCalls = 0;
  const client = createClaimsTestApiClient(env, async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('/token')) {
      tokenCalls += 1;
      return jsonResponse({ IsSuccess: true, OData: { access_token: `token-${tokenCalls}`, expires_in: 1799 } });
    }
    dataCalls += 1;
    return dataCalls === 1 ? jsonResponse({}, 401) : jsonResponse({ IsSuccess: true, OData: [], TotalCount: 0 });
  });

  await client.fetchClosedClaims('2026-11-01', '2026-11-02');
  assert.equal(tokenCalls, 2);
  assert.equal(dataCalls, 2);
});

test('client preserves configured hours, minutes and seconds in API query windows', async () => {
  const seen: URL[] = [];
  const client = createClaimsTestApiClient(env, async input => {
    const url = new URL(input);
    seen.push(url);
    return url.pathname.endsWith('/token')
      ? jsonResponse({ IsSuccess: true, OData: { access_token: 'token-value', expires_in: 1799 } })
      : jsonResponse({ IsSuccess: true, OData: [], TotalCount: 0 });
  });
  await client.fetchClosedClaims('2026-11-01 12:34:56', '2026-11-02 01:02:03');
  assert.equal(seen[1].searchParams.get('StartTime'), '2026-11-01 12:34:56');
  assert.equal(seen[1].searchParams.get('EndTime'), '2026-11-02 01:02:03');
});

test('production client uses the explicit production host and refuses HTTP', async () => {
  let calls = 0;
  const production = createClaimsApiClient({ CLAIMS_PRODUCTION_API_CLIENT_ID: 'prod-client', CLAIMS_PRODUCTION_API_CLIENT_SECRET: 'prod-secret' }, async input => {
    calls += 1;
    const url = new URL(input);
    assert.equal(url.origin, 'https://claims-api.example.com');
    if (url.pathname.endsWith('/token')) return jsonResponse({ IsSuccess: true, OData: { access_token: 'prod-token', expires_in: 1800 } });
    return jsonResponse({ IsSuccess: true, OData: [], TotalCount: 0 });
  }, {
    baseUrl: 'https://claims-api.example.com',
    clientIdEnv: 'CLAIMS_PRODUCTION_API_CLIENT_ID',
    clientSecretEnv: 'CLAIMS_PRODUCTION_API_CLIENT_SECRET',
  });
  await production.fetchClosedClaims('2026-11-01', '2026-11-02');
  assert.equal(calls, 2);

  let insecureCalls = 0;
  const insecure = createClaimsApiClient({}, async () => { insecureCalls += 1; return jsonResponse({}); }, {
    baseUrl: 'http://claims-api.example.com', clientIdEnv: 'CLIENT_ID', clientSecretEnv: 'CLIENT_SECRET',
  });
  await assert.rejects(insecure.fetchClosedClaims('2026-11-01', '2026-11-02'), /HTTPS/);
  assert.equal(insecureCalls, 0);
});

test('client retries transient API server failures within a bounded attempt count', async () => {
  let tokenCalls = 0;
  let dataCalls = 0;
  const client = createClaimsTestApiClient(env, async input => {
    const url = new URL(input);
    if (url.pathname.endsWith('/token')) {
      tokenCalls += 1;
      return jsonResponse({ IsSuccess: true, OData: { access_token: 'token-value', expires_in: 1800 } });
    }
    dataCalls += 1;
    return dataCalls < 3 ? jsonResponse({}, 503) : jsonResponse({ IsSuccess: true, OData: [], TotalCount: 0 });
  });
  await client.fetchClosedClaims('2026-11-01', '2026-11-02');
  assert.equal(tokenCalls, 1);
  assert.equal(dataCalls, 3);
});

test('client rejects invalid or empty closed-date windows before network access', async () => {
  let calls = 0;
  const client = createClaimsTestApiClient(env, async () => {
    calls += 1;
    return jsonResponse({});
  });
  await assert.rejects(client.fetchClosedClaims('2026-11-02', '2026-11-02'), /结束时间/);
  await assert.rejects(client.fetchClosedClaims('2026-02-30', '2026-03-01'), /有效日期/);
  assert.equal(calls, 0);
});

test('historical claim query ranges split into contiguous non-overlapping windows', () => {
  assert.deepEqual(splitClosedClaimsRange('2026-01-01', '2026-03-05', 30), [
    { start: '2026-01-01', end: '2026-01-31' },
    { start: '2026-01-31', end: '2026-03-02' },
    { start: '2026-03-02', end: '2026-03-05' },
  ]);
  assert.throws(() => splitClosedClaimsRange('2026-02-30', '2026-03-05'), /范围或分段天数无效/);
});

test('closed query windows stop at supplied statistic and detail cutoffs', () => {
  assert.deepEqual(splitClosedClaimsRange('2026-01-01', '2026-03-05', 30, ['2026-02-24', '2026-02-03']), [
    { start: '2026-01-01', end: '2026-01-31' },
    { start: '2026-01-31', end: '2026-02-03' },
    { start: '2026-02-03', end: '2026-02-24' },
    { start: '2026-02-24', end: '2026-03-05' },
  ]);
  assert.throws(() => splitClosedClaimsRange('2026-01-01', '2026-03-05', 30, ['2025-12-31']), /分段边界无效/);
});

test('live staging refuses HTTP before API credentials or database access are used without transport approval', () => {
  const environment = { ...process.env };
  for (const key of [
    'SUPABASE_TEST_IMPORTER_DATABASE_URL', 'CLAIMS_TEST_API_CLIENT_ID', 'CLAIMS_TEST_API_CLIENT_SECRET',
    'CLAIMS_TEST_CLOUD_PROCESSING_APPROVAL_REF',
  ]) delete environment[key];
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/fetch-stage-claims-api.ts', '2026-11-01', '2026-11-02'], {
    encoding: 'utf8',
    env: {
      ...environment,
      CLAIMS_DATA_ENVIRONMENT: 'test',
      SUPABASE_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa',
      SUPABASE_TEST_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa',
      CLAIMS_TEST_API_DATA_CLASSIFICATION: 'synthetic',
      CLAIMS_TEST_API_DATA_APPROVAL_REF: 'TEST-API-APPROVAL',
      CLAIMS_TEST_ALLOW_HTTP: 'true',
      CLAIMS_TEST_TRANSPORT_APPROVAL_REF: '',
    },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /CLAIMS_TEST_TRANSPORT_APPROVAL_REF/);
  assert.equal(result.stdout, '');
});

test('local approved-real API staging does not require cloud approval and checks credentials before network access', () => {
  const environment = { ...process.env };
  for (const key of ['CLAIMS_TEST_API_CLIENT_ID', 'CLAIMS_TEST_API_CLIENT_SECRET']) delete environment[key];
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/fetch-stage-claims-api.ts', '2026-11-01', '2026-11-02'], {
    encoding: 'utf8',
    env: {
      ...environment,
      CLAIMS_DATA_ENVIRONMENT: 'test',
      CLAIMS_TEST_SQLSERVER_DATABASE: 'TRM_Claims_Test',
      CLAIMS_TEST_API_DATA_CLASSIFICATION: 'approved-real',
      CLAIMS_TEST_API_DATA_APPROVAL_REF: 'LOCAL-USER-APPROVAL',
      CLAIMS_TEST_CLOUD_PROCESSING_APPROVAL_REF: '',
      CLAIMS_TEST_ALLOW_HTTP: 'true',
      CLAIMS_TEST_TRANSPORT_APPROVAL_REF: 'LOCAL-HTTP-APPROVAL',
      CLAIMS_TEST_API_CLIENT_ID: '',
      CLAIMS_TEST_API_CLIENT_SECRET: '',
    },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /CLAIMS_TEST_API_CLIENT_ID/);
  assert.equal(result.stdout, '');
});
