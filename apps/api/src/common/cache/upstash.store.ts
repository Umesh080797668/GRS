/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- network JSON / registry lookups are untyped */
import { readSecret } from '../crypto/secret-source';
import { SharedCacheStore } from './cache.types';

type Cmd = Array<string | number>;
type FetchFn = (
  input: string,
  init: unknown,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface UpstashStoreOptions {
  url: string;
  token: string;
  timeoutMs?: number;
  fetchImpl?: FetchFn;
}

/**
 * L2 over the Redis REST protocol (Upstash, Vercel KV and compatible gateways such as
 * Serverless-Redis-HTTP). HTTP is the right transport for serverless: no TCP connection to
 * keep alive or exhaust, nothing to pool, and it works from any region the function runs in.
 *
 * Every method throws on transport/protocol failure; CacheService owns the retry-free,
 * fail-soft policy (circuit breaker + fallback to L1/loader).
 */
export class UpstashRestStore implements SharedCacheStore {
  readonly name = 'redis-rest';
  private readonly url: string;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchFn;

  constructor(opts: UpstashStoreOptions) {
    this.url = opts.url.replace(/\/+$/, '');
    this.token = opts.token;
    this.timeoutMs = opts.timeoutMs ?? 400;
    this.fetchImpl = opts.fetchImpl ?? ((globalThis as any).fetch as FetchFn);
    if (!this.fetchImpl)
      throw new Error('global fetch is not available (Node 18+ required)');
  }

  async get(key: string): Promise<string | null> {
    const r = await this.exec(['GET', key]);
    return typeof r === 'string' ? r : null;
  }

  async mget(keys: string[]): Promise<Array<string | null>> {
    if (keys.length === 0) return [];
    const r = await this.exec(['MGET', ...keys]);
    return Array.isArray(r)
      ? r.map((v) => (typeof v === 'string' ? v : null))
      : keys.map(() => null);
  }

  async set(key: string, value: string, ttlMs: number): Promise<void> {
    await this.exec(['SET', key, value, 'PX', Math.max(1, Math.floor(ttlMs))]);
  }

  async del(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    await this.exec(['DEL', ...keys]);
  }

  async incrWindow(
    key: string,
    windowMs: number,
  ): Promise<{ count: number; ttlMs: number }> {
    const [count, pttl] = await this.pipeline([
      ['INCR', key],
      ['PTTL', key],
    ]);
    let ttlMs = Number(pttl);
    // First hit of a window (or a key that lost its expiry): start the window now.
    if (Number(count) === 1 || !(ttlMs > 0)) {
      await this.exec(['PEXPIRE', key, Math.max(1, Math.floor(windowMs))]);
      ttlMs = windowMs;
    }
    return { count: Number(count), ttlMs };
  }

  async ping(): Promise<boolean> {
    try {
      return (await this.exec(['PING'])) === 'PONG';
    } catch {
      return false;
    }
  }

  private async exec(cmd: Cmd): Promise<unknown> {
    const res = await this.post(this.url, cmd);
    if (res && typeof res === 'object' && 'error' in res && res.error) {
      throw new Error(`redis error: ${String(res.error).slice(0, 200)}`);
    }
    return res?.result;
  }

  private async pipeline(cmds: Cmd[]): Promise<unknown[]> {
    const res = await this.post(`${this.url}/pipeline`, cmds);
    if (!Array.isArray(res))
      throw new Error('redis pipeline: unexpected response');
    return res.map((item) => {
      if (item && item.error)
        throw new Error(`redis error: ${String(item.error).slice(0, 200)}`);
      return item?.result;
    });
  }

  private async post(url: string, body: unknown): Promise<any> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const r = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!r.ok) throw new Error(`redis http ${r.status}`);
      return await r.json();
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Builds the shared store from the environment, or returns null when none is configured.
 *   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   (or the Vercel KV names KV_REST_API_URL / KV_REST_API_TOKEN)
 *   The token also accepts UPSTASH_REDIS_REST_TOKEN_FILE (see secret-source.ts).
 *   CACHE_L2_ENABLED=false forces L1-only; CACHE_L2_TIMEOUT_MS tunes the per-call timeout (default 400).
 */
export function createSharedStoreFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): UpstashRestStore | null {
  if (env.CACHE_L2_ENABLED === 'false') return null;
  const url = (env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || '').trim();
  const token = (
    readSecret('UPSTASH_REDIS_REST_TOKEN', env) ||
    readSecret('KV_REST_API_TOKEN', env) ||
    ''
  ).trim();
  if (!url || !token) return null;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('UPSTASH_REDIS_REST_URL is not a valid URL');
  }
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(
    parsed.hostname,
  );
  if (parsed.protocol !== 'https:' && !local) {
    // The bearer token would travel in clear text.
    throw new Error('UPSTASH_REDIS_REST_URL must use https');
  }
  return new UpstashRestStore({
    url,
    token,
    timeoutMs: Number(env.CACHE_L2_TIMEOUT_MS) || 400,
  });
}
