import type { Request } from 'express';

export type VerifiedSession = { authenticated: true; subject: string; displayName: string; audience: 'internal' | 'customer' };
export type SessionVerifier = ((request: Pick<Request, 'get'>) => Promise<VerifiedSession | null>) & { configured: boolean };

type SessionVerifierOptions = {
  url?: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  allowLocalHttpForTests?: boolean;
};

const RESPONSE_LIMIT = 4096;

function validVerifierUrl(value: string, allowLocalHttpForTests: boolean): boolean {
  try {
    const url = new URL(value);
    const localHttp = allowLocalHttpForTests && url.protocol === 'http:'
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return (url.protocol === 'https:' || localHttp)
      && !url.username && !url.password && !url.hash;
  } catch {
    return false;
  }
}

/**
 * Calls the organization's internal session-verification endpoint. The endpoint
 * contract is intentionally small: it receives the browser Cookie and a service
 * bearer token, and returns { authenticated: true, subject, displayName,
 * audience: 'internal' | 'customer' } for a live session.
 */
export function createSessionVerifier(options: SessionVerifierOptions = {}): SessionVerifier {
  const url = options.url ?? process.env.SESSION_VERIFY_URL ?? '';
  const token = options.token ?? process.env.SESSION_VERIFY_TOKEN ?? '';
  const timeoutMs = options.timeoutMs ?? 2000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const enabled = !!token && validVerifierUrl(url, options.allowLocalHttpForTests ?? false)
    && Number.isFinite(timeoutMs) && timeoutMs > 0;

  const verify: SessionVerifier = Object.assign(async (request: Pick<Request, 'get'>) => {
    if (!enabled) return null;
    const cookie = request.get('cookie');
    if (!cookie || /[\r\n]/.test(cookie)) return null;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Session verification timed out'));
      }, timeoutMs);
    });

    try {
      const verification = (async () => {
        const response = await fetchImpl(url, {
          method: 'GET',
          redirect: 'error',
          cache: 'no-store',
          signal: controller.signal,
          headers: {
            accept: 'application/json',
            authorization: `Bearer ${token}`,
            cookie,
          },
        });
        if (!response.ok) return null;
        const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
        if (contentType !== 'application/json' && !contentType?.endsWith('+json')) return null;
        const length = Number(response.headers.get('content-length'));
        if (Number.isFinite(length) && length > RESPONSE_LIMIT) return null;
        const body = await response.text();
        if (body.length > RESPONSE_LIMIT) return null;
        const data: unknown = JSON.parse(body);
        if (!data || typeof data !== 'object') return null;
        const result = data as Record<string, unknown>;
        if (result.authenticated !== true || typeof result.displayName !== 'string') return null;
        const displayName = result.displayName.trim();
        if (!displayName || displayName.length > 128) return null;
        if (typeof result.subject !== 'string' || !result.subject.trim() || result.subject.length > 256) return null;
        if (result.audience !== 'internal' && result.audience !== 'customer') return null;
        const audience = result.audience as VerifiedSession['audience'];
        return { authenticated: true as const, subject: result.subject.trim(), displayName, audience };
      })();
      return await Promise.race([verification, timeout]);
    } catch {
      // Fail closed without logging cookies, service tokens, or verifier responses.
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }, { configured: enabled });
  return verify;
}
