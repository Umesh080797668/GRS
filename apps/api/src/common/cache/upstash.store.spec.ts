import { UpstashRestStore, createSharedStoreFromEnv } from './upstash.store';

function fakeFetch(handler: (url: string, body: any) => any) {
  const calls: Array<{ url: string; body: any; headers: any }> = [];
  const fn = jest.fn(async (url: string, init: any) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers });
    const out = handler(url, body);
    return {
      ok: out?.__status ? out.__status < 400 : true,
      status: out?.__status ?? 200,
      json: async () => out,
    };
  });
  return { fn: fn as any, calls };
}

describe('UpstashRestStore', () => {
  it('sends commands as authenticated JSON POSTs', async () => {
    const f = fakeFetch(() => ({ result: 'v' }));
    const s = new UpstashRestStore({
      url: 'https://r.example/',
      token: 'tok',
      fetchImpl: f.fn,
    });
    expect(await s.get('k')).toBe('v');
    expect(f.calls[0].url).toBe('https://r.example');
    expect(f.calls[0].body).toEqual(['GET', 'k']);
    expect(f.calls[0].headers.Authorization).toBe('Bearer tok');
  });

  it('SET always carries a PX expiry; MGET maps nulls', async () => {
    const f = fakeFetch((_u, b) =>
      b[0] === 'MGET' ? { result: ['a', null] } : { result: 'OK' },
    );
    const s = new UpstashRestStore({
      url: 'https://r.example',
      token: 't',
      fetchImpl: f.fn,
    });
    await s.set('k', 'v', 1500.9);
    expect(f.calls[0].body).toEqual(['SET', 'k', 'v', 'PX', 1500]);
    expect(await s.mget(['x', 'y'])).toEqual(['a', null]);
    expect(await s.mget([])).toEqual([]);
  });

  it('incrWindow starts the window on the first hit only', async () => {
    let n = 0;
    const f = fakeFetch((url, b) => {
      if (url.endsWith('/pipeline')) {
        n++;
        return n === 1
          ? [{ result: 1 }, { result: -1 }]
          : [{ result: 2 }, { result: 40_000 }];
      }
      return { result: 1 };
    });
    const s = new UpstashRestStore({
      url: 'https://r.example',
      token: 't',
      fetchImpl: f.fn,
    });
    expect(await s.incrWindow('rl', 60_000)).toEqual({
      count: 1,
      ttlMs: 60_000,
    });
    expect(
      f.calls.some((c) => c.body[0] === 'PEXPIRE' && c.body[2] === 60_000),
    ).toBe(true);
    const before = f.calls.length;
    expect(await s.incrWindow('rl', 60_000)).toEqual({
      count: 2,
      ttlMs: 40_000,
    });
    expect(f.calls.length).toBe(before + 1); // no PEXPIRE the second time
  });

  it('repairs a counter that lost its expiry', async () => {
    const f = fakeFetch((url) =>
      url.endsWith('/pipeline')
        ? [{ result: 7 }, { result: -1 }]
        : { result: 1 },
    );
    const s = new UpstashRestStore({
      url: 'https://r.example',
      token: 't',
      fetchImpl: f.fn,
    });
    await s.incrWindow('rl', 1000);
    expect(f.calls.some((c) => c.body[0] === 'PEXPIRE')).toBe(true);
  });

  it('throws on HTTP and redis errors (the service turns these into fail-soft)', async () => {
    const http = new UpstashRestStore({
      url: 'https://r.example',
      token: 't',
      fetchImpl: fakeFetch(() => ({ __status: 500 })).fn,
    });
    await expect(http.get('k')).rejects.toThrow('redis http 500');
    const redis = new UpstashRestStore({
      url: 'https://r.example',
      token: 't',
      fetchImpl: fakeFetch(() => ({ error: 'WRONGTYPE' })).fn,
    });
    await expect(redis.get('k')).rejects.toThrow('WRONGTYPE');
  });

  it('aborts a hung request at the timeout', async () => {
    const hang: any = jest.fn(
      (_u: string, init: any) =>
        new Promise((_, rej) =>
          init.signal.addEventListener('abort', () =>
            rej(new Error('aborted')),
          ),
        ),
    );
    const s = new UpstashRestStore({
      url: 'https://r.example',
      token: 't',
      timeoutMs: 20,
      fetchImpl: hang,
    });
    await expect(s.get('k')).rejects.toThrow('aborted');
  });

  it('ping is a boolean, never a throw', async () => {
    const s = new UpstashRestStore({
      url: 'https://r.example',
      token: 't',
      fetchImpl: fakeFetch(() => ({ __status: 503 })).fn,
    });
    expect(await s.ping()).toBe(false);
  });
});

describe('createSharedStoreFromEnv', () => {
  it('returns null when nothing is configured or L2 is switched off', () => {
    expect(createSharedStoreFromEnv({})).toBeNull();
    expect(
      createSharedStoreFromEnv({
        UPSTASH_REDIS_REST_URL: 'https://x',
        UPSTASH_REDIS_REST_TOKEN: 't',
        CACHE_L2_ENABLED: 'false',
      }),
    ).toBeNull();
    expect(
      createSharedStoreFromEnv({ UPSTASH_REDIS_REST_URL: 'https://x' }),
    ).toBeNull();
  });

  it('accepts Upstash and Vercel KV variable names', () => {
    expect(
      createSharedStoreFromEnv({
        UPSTASH_REDIS_REST_URL: 'https://x',
        UPSTASH_REDIS_REST_TOKEN: 't',
      }),
    ).not.toBeNull();
    expect(
      createSharedStoreFromEnv({
        KV_REST_API_URL: 'https://x',
        KV_REST_API_TOKEN: 't',
      }),
    ).not.toBeNull();
  });

  it('refuses to send the token over plain http except to localhost', () => {
    expect(() =>
      createSharedStoreFromEnv({
        UPSTASH_REDIS_REST_URL: 'http://redis.internal',
        UPSTASH_REDIS_REST_TOKEN: 't',
      }),
    ).toThrow('https');
    expect(
      createSharedStoreFromEnv({
        UPSTASH_REDIS_REST_URL: 'http://localhost:8079',
        UPSTASH_REDIS_REST_TOKEN: 't',
      }),
    ).not.toBeNull();
  });
});
