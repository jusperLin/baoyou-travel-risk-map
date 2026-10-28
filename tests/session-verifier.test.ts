import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionVerifier } from '../server/session-verifier.js';

function request(cookie?: string) {
  return { get: (name: string) => name.toLowerCase() === 'cookie' ? cookie : undefined } as never;
}

function response(status: number, body: string) {
  return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}

const base = { url: 'https://sso.internal.example/session/verify', token: 'service-secret' };

test('session verifier fails closed when configuration or browser cookie is missing', async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => { calls++; return response(200, '{"authenticated":true,"displayName":"A"}'); };
  assert.equal(await createSessionVerifier({ fetchImpl })(request('sid=abc')), null);
  assert.equal(await createSessionVerifier({ ...base, fetchImpl })(request()), null);
  assert.equal(calls, 0);
});

test('session verifier forwards only cookie and service authorization and accepts the trusted identity and audience', async () => {
  let received: { url: RequestInfo | URL; init?: RequestInit } | undefined;
  const fetchImpl: typeof fetch = async (url, init) => {
    received = { url, init };
    return response(200, '{"authenticated":true,"subject":"employee-123","displayName":"  数据用户  ","audience":"internal"}');
  };
  const result = await createSessionVerifier({ ...base, fetchImpl })(request('sid=abc; theme=blue'));
  assert.deepEqual(result, { authenticated: true, subject: 'employee-123', displayName: '数据用户', audience: 'internal' });
  assert.equal(received?.url, base.url);
  assert.equal(received?.init?.method, 'GET');
  assert.equal(received?.init?.redirect, 'error');
  assert.equal(received?.init?.cache, 'no-store');
  assert.deepEqual(Object.keys(received?.init?.headers || {}).sort(), ['accept', 'authorization', 'cookie']);
  assert.equal((received?.init?.headers as Record<string, string>).cookie, 'sid=abc; theme=blue');
  assert.equal((received?.init?.headers as Record<string, string>).authorization, 'Bearer service-secret');
});

test('expired sessions and malformed verifier responses stay unauthenticated', async () => {
  const expired = createSessionVerifier({ ...base, fetchImpl: async () => response(401, '') });
  assert.equal(await expired(request('sid=expired')), null);
  for (const body of [
    '{"authenticated":false,"displayName":"User"}',
    '{"authenticated":true,"displayName":"   "}',
    '{"authenticated":true,"displayName":4}',
    '{"authenticated":true,"subject":"user-1","displayName":"User"}',
    '{"authenticated":true,"subject":"user-1","displayName":"User","audience":"admin"}',
    '{broken',
    'null',
  ]) {
    const verifier = createSessionVerifier({ ...base, fetchImpl: async () => response(200, body) });
    assert.equal(await verifier(request('sid=abc')), null, body);
  }
});

test('session verifier rejects non-HTTPS URLs except explicit localhost test URLs', async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => { calls++; return response(200, '{"authenticated":true,"subject":"user-1","displayName":"A","audience":"internal"}'); };
  for (const url of ['http://sso.internal.example/verify', 'https://user:pass@sso.internal.example/verify', 'not a URL']) {
    assert.equal(await createSessionVerifier({ ...base, url, fetchImpl })(request('sid=abc')), null);
  }
  const local = createSessionVerifier({ ...base, url: 'http://localhost:3001/verify', fetchImpl, allowLocalHttpForTests: true });
  assert.deepEqual(await local(request('sid=abc')), { authenticated: true, subject: 'user-1', displayName: 'A', audience: 'internal' });
  assert.equal(calls, 1);
});

test('session verifier fails closed on timeout, network error, and unsafe cookie headers', async () => {
  const timedOut = createSessionVerifier({ ...base, timeoutMs: 5, fetchImpl: (_input, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }) });
  assert.equal(await timedOut(request('sid=abc')), null);
  const networkError = createSessionVerifier({ ...base, fetchImpl: async () => { throw new Error('network failed'); } });
  assert.equal(await networkError(request('sid=abc')), null);
  assert.equal(await networkError(request('sid=abc\r\nX-Injected: yes')), null);
});
