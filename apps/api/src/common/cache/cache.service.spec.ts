import { CacheService } from './cache.service';
import { FakeSharedStore } from './fake-shared-store';

const flush = () => new Promise((r) => setImmediate(r));

describe('CacheService', () => {
  let t: number;
  const now = () => t;
  beforeEach(() => {
    t = 1_000_000;
    delete process.env.CACHE_TTL_TEST_NS_MS;
  });

  const make = (extra: any = {}) =>
    new CacheService({
      now,
      l2: null,
      policies: { 'test.ns': { ttlMs: 1000, staleMs: 0, jitter: 0 } },
      ...extra,
    });

  describe('read-through', () => {
    it('loads once and serves later reads from memory', async () => {
      const c = make();
      const loader = jest.fn().mockResolvedValue({ a: 1 });
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toEqual({ a: 1 });
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toEqual({ a: 1 });
      expect(loader).toHaveBeenCalledTimes(1);
      const s = c.stats().namespaces['test.ns'];
      expect(s.misses).toBe(1);
      expect(s.hitsL1).toBe(1);
      expect(s.hitRatio).toBe(0.5);
    });

    it('keys differ by every part', async () => {
      const c = make();
      const loader = jest.fn().mockImplementation(async () => Math.random());
      const a = await c.getOrLoad('test.ns', ['a', 1], loader);
      const b = await c.getOrLoad('test.ns', ['a', 2], loader);
      expect(a).not.toBe(b);
      expect(loader).toHaveBeenCalledTimes(2);
    });

    it('expires after the TTL', async () => {
      const c = make();
      const loader = jest
        .fn()
        .mockResolvedValueOnce('v1')
        .mockResolvedValueOnce('v2');
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('v1');
      t += 999;
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('v1');
      t += 2;
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('v2');
    });

    it('hits are isolated copies: mutating a result cannot poison the cache', async () => {
      const c = make();
      await c.getOrLoad('test.ns', ['k'], async () => ({ list: [1, 2] }));
      const first: any = await c.getOrLoad('test.ns', ['k'], async () => ({
        list: [],
      }));
      first.list.push(99);
      const second: any = await c.getOrLoad('test.ns', ['k'], async () => ({
        list: [],
      }));
      expect(second.list).toEqual([1, 2]);
    });

    it('does not cache loader errors', async () => {
      const c = make();
      const loader = jest
        .fn()
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValueOnce('ok');
      await expect(c.getOrLoad('test.ns', ['k'], loader)).rejects.toThrow(
        'db down',
      );
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('ok');
    });

    it('shouldCache=false returns the value without storing it', async () => {
      const c = make();
      const loader = jest.fn().mockResolvedValue('degraded');
      await c.getOrLoad('test.ns', ['k'], loader, { shouldCache: () => false });
      await c.getOrLoad('test.ns', ['k'], loader, { shouldCache: () => false });
      expect(loader).toHaveBeenCalledTimes(2);
    });

    it('does not store values over the size cap, nor non-JSON values', async () => {
      const c = make({ maxValueBytes: 50 });
      const big = jest.fn().mockResolvedValue('x'.repeat(500));
      await c.getOrLoad('test.ns', ['big'], big);
      await c.getOrLoad('test.ns', ['big'], big);
      expect(big).toHaveBeenCalledTimes(2);
      const bigint = jest.fn().mockResolvedValue({ n: BigInt(1) });
      await expect(
        c.getOrLoad('test.ns', ['bi'], bigint),
      ).resolves.toBeDefined();
      await c.getOrLoad('test.ns', ['bi'], bigint);
      expect(bigint).toHaveBeenCalledTimes(2);
    });

    it('refresh:true skips the read but stores the new value', async () => {
      const c = make();
      const loader = jest
        .fn()
        .mockResolvedValueOnce('old')
        .mockResolvedValueOnce('new');
      await c.getOrLoad('test.ns', ['k'], loader);
      expect(
        await c.getOrLoad('test.ns', ['k'], loader, { refresh: true }),
      ).toBe('new');
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('new');
    });
  });

  describe('single flight', () => {
    it('runs one loader for concurrent misses', async () => {
      const c = make();
      let release!: (v: string) => void;
      const loader = jest
        .fn()
        .mockImplementation(() => new Promise<string>((r) => (release = r)));
      const calls = Array.from({ length: 20 }, () =>
        c.getOrLoad('test.ns', ['k'], loader),
      );
      await flush();
      release('shared');
      expect(await Promise.all(calls)).toEqual(Array(20).fill('shared'));
      expect(loader).toHaveBeenCalledTimes(1);
      expect(c.stats().namespaces['test.ns'].coalesced).toBe(19);
    });

    it('propagates a loader failure to every waiter and then recovers', async () => {
      const c = make();
      let fail!: (e: Error) => void;
      const loader = jest
        .fn()
        .mockImplementationOnce(() => new Promise((_, rej) => (fail = rej)))
        .mockResolvedValueOnce('fine');
      const p = [
        c.getOrLoad('test.ns', ['k'], loader),
        c.getOrLoad('test.ns', ['k'], loader),
      ];
      await flush();
      fail(new Error('boom'));
      await expect(p[0]).rejects.toThrow('boom');
      await expect(p[1]).rejects.toThrow('boom');
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('fine');
    });
  });

  describe('stale-while-revalidate', () => {
    const swr = {
      policies: { 'test.ns': { ttlMs: 1000, staleMs: 5000, jitter: 0 } },
    };

    it('serves stale instantly and refreshes behind the response', async () => {
      const c = make(swr);
      const loader = jest
        .fn()
        .mockResolvedValueOnce('v1')
        .mockResolvedValueOnce('v2');
      await c.getOrLoad('test.ns', ['k'], loader);
      t += 1500; // past fresh, inside the stale window
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('v1');
      await flush();
      expect(loader).toHaveBeenCalledTimes(2);
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('v2');
      expect(c.stats().namespaces['test.ns'].stale).toBe(1);
    });

    it('keeps serving stale when the refresh fails, until the hard expiry', async () => {
      const c = make(swr);
      const loader = jest
        .fn()
        .mockResolvedValueOnce('v1')
        .mockRejectedValue(new Error('db down'));
      await c.getOrLoad('test.ns', ['k'], loader);
      t += 2000;
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('v1');
      await flush();
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('v1');
      expect(c.stats().namespaces['test.ns'].staleOnError).toBeGreaterThan(0);
      t += 10_000; // beyond fresh + stale: must not be served
      await expect(c.getOrLoad('test.ns', ['k'], loader)).rejects.toThrow(
        'db down',
      );
    });
  });

  describe('tag invalidation', () => {
    it('invalidates matching entries only', async () => {
      const c = make();
      const a = jest
        .fn()
        .mockResolvedValueOnce('a1')
        .mockResolvedValueOnce('a2');
      const b = jest.fn().mockResolvedValue('b1');
      await c.getOrLoad('test.ns', ['a'], a, { tags: ['grp:1'] });
      await c.getOrLoad('test.ns', ['b'], b, { tags: ['grp:2'] });
      await c.invalidateTags(['grp:1']);
      expect(await c.getOrLoad('test.ns', ['a'], a, { tags: ['grp:1'] })).toBe(
        'a2',
      );
      expect(await c.getOrLoad('test.ns', ['b'], b, { tags: ['grp:2'] })).toBe(
        'b1',
      );
      expect(b).toHaveBeenCalledTimes(1);
    });

    it('never serves an invalidated entry even inside its stale window', async () => {
      const c = make({
        policies: { 'test.ns': { ttlMs: 1000, staleMs: 60_000, jitter: 0 } },
      });
      const loader = jest
        .fn()
        .mockResolvedValueOnce('old')
        .mockResolvedValueOnce('new');
      await c.getOrLoad('test.ns', ['k'], loader, { tags: ['t'] });
      await c.invalidateTags(['t']);
      expect(await c.getOrLoad('test.ns', ['k'], loader, { tags: ['t'] })).toBe(
        'new',
      );
    });

    it('an invalidation that lands while the loader runs makes the result stale at birth', async () => {
      const c = make();
      let release!: (v: string) => void;
      const slow = jest
        .fn()
        .mockImplementationOnce(
          () => new Promise<string>((r) => (release = r)),
        );
      const first = c.getOrLoad('test.ns', ['k'], slow, { tags: ['t'] });
      await flush();
      await c.invalidateTags(['t']); // write committed while the (old) read is in flight
      release('read-before-write');
      expect(await first).toBe('read-before-write'); // the in-flight caller still gets its value
      const fresh = jest.fn().mockResolvedValue('read-after-write');
      expect(await c.getOrLoad('test.ns', ['k'], fresh, { tags: ['t'] })).toBe(
        'read-after-write',
      );
    });

    it('invalidateNamespace and invalidateAll', async () => {
      const c = make({
        policies: {
          'test.ns': { ttlMs: 1000, jitter: 0 },
          other: { ttlMs: 1000, jitter: 0 },
        },
      });
      const a = jest.fn().mockResolvedValue(1);
      const o = jest.fn().mockResolvedValue(2);
      await c.getOrLoad('test.ns', ['k'], a);
      await c.getOrLoad('other', ['k'], o);
      await c.invalidateNamespace('test.ns');
      await c.getOrLoad('test.ns', ['k'], a);
      await c.getOrLoad('other', ['k'], o);
      expect(a).toHaveBeenCalledTimes(2);
      expect(o).toHaveBeenCalledTimes(1);
      await c.invalidateAll();
      await c.getOrLoad('other', ['k'], o);
      expect(o).toHaveBeenCalledTimes(2);
    });

    it('invalidateKey drops one key locally', async () => {
      const c = make();
      const loader = jest.fn().mockResolvedValue('v');
      await c.getOrLoad('test.ns', ['k'], loader);
      await c.invalidateKey('test.ns', ['k']);
      await c.getOrLoad('test.ns', ['k'], loader);
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });

  describe('two instances sharing an L2 store', () => {
    const pair = (tagSyncMs = 1000) => {
      const shared = new FakeSharedStore(now);
      const mk = () => make({ l2: shared, tagSyncMs });
      return { shared, a: mk(), b: mk() };
    };

    it('instance B is served from L2 what instance A loaded', async () => {
      const { a, b } = pair();
      const loadA = jest.fn().mockResolvedValue({ n: 1 });
      const loadB = jest.fn().mockResolvedValue({ n: 2 });
      await a.getOrLoad('test.ns', ['k'], loadA);
      await flush();
      expect(await b.getOrLoad('test.ns', ['k'], loadB)).toEqual({ n: 1 });
      expect(loadB).not.toHaveBeenCalled();
      expect(b.stats().namespaces['test.ns'].hitsL2).toBe(1);
    });

    it('an invalidation on A reaches B within tagSyncMs', async () => {
      const { a, b } = pair(1000);
      const loadB = jest
        .fn()
        .mockResolvedValueOnce('old')
        .mockResolvedValueOnce('new');
      await b.getOrLoad('test.ns', ['k'], loadB, { tags: ['t'] });
      await a.invalidateTags(['t']);
      // B trusts the tag version it fetched for up to tagSyncMs...
      expect(await b.getOrLoad('test.ns', ['k'], loadB, { tags: ['t'] })).toBe(
        'old',
      );
      t += 1001; // ...and not a millisecond longer
      expect(await b.getOrLoad('test.ns', ['k'], loadB, { tags: ['t'] })).toBe(
        'new',
      );
    });

    it('tagSyncMs=0 makes invalidation visible to the other instance immediately', async () => {
      const { a, b } = pair(0);
      const loadB = jest
        .fn()
        .mockResolvedValueOnce('old')
        .mockResolvedValueOnce('new');
      await b.getOrLoad('test.ns', ['k'], loadB, { tags: ['t'] });
      await a.invalidateTags(['t']);
      expect(await b.getOrLoad('test.ns', ['k'], loadB, { tags: ['t'] })).toBe(
        'new',
      );
    });

    it('a lost tag key (Redis eviction/restart) invalidates instead of reviving old entries', async () => {
      const { shared, a, b } = pair(0);
      const loader = jest
        .fn()
        .mockResolvedValueOnce('v1')
        .mockResolvedValueOnce('v2');
      await a.getOrLoad('test.ns', ['k'], loader, { tags: ['t'] });
      await a.invalidateTags(['t']);
      await b.getOrLoad('test.ns', ['k'], loader, { tags: ['t'] }); // caches under the bumped version
      shared.data.clear();
      const fresh = make({ l2: shared, tagSyncMs: 0 });
      expect(
        await fresh.getOrLoad('test.ns', ['k'], async () => 'v3', {
          tags: ['t'],
        }),
      ).toBe('v3');
    });
  });

  describe('shared store failures', () => {
    it('never fail the request; fall back to L1 and the loader', async () => {
      const shared = new FakeSharedStore(now);
      shared.failing = true;
      const c = make({ l2: shared });
      const loader = jest.fn().mockResolvedValue('ok');
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('ok');
      expect(await c.getOrLoad('test.ns', ['k'], loader)).toBe('ok'); // L1 still works
      expect(loader).toHaveBeenCalledTimes(1);
      await expect(c.invalidateTags(['t'])).resolves.toBe(false); // reported, not thrown
    });

    it('opens the circuit after repeated failures and stops calling the store', async () => {
      const shared = new FakeSharedStore(now);
      shared.failing = true;
      const c = make({ l2: shared });
      for (let i = 0; i < 12; i++)
        await c.getOrLoad('test.ns', ['k' + i], async () => i);
      await flush();
      expect(c.stats().l2.circuit).toBe('open');
      const callsWhenOpen =
        shared.calls.get + shared.calls.set + shared.calls.mget;
      await c.getOrLoad('test.ns', ['another'], async () => 1);
      expect(shared.calls.get + shared.calls.set + shared.calls.mget).toBe(
        callsWhenOpen,
      );
      // recovers after the cooldown
      shared.failing = false;
      t += 16_000;
      await c.getOrLoad('test.ns', ['probe'], async () => 1);
      await flush();
      expect(c.stats().l2.circuit).toBe('closed');
    });

    it('strict namespaces bypass the cache while the shared store is down', async () => {
      const shared = new FakeSharedStore(now);
      const c = make({
        l2: shared,
        policies: {
          'sec.ns': { ttlMs: 5000, jitter: 0, strict: true, l2: false },
        },
      });
      const loader = jest.fn().mockResolvedValue('row');
      await c.getOrLoad('sec.ns', ['k'], loader);
      await c.getOrLoad('sec.ns', ['k'], loader);
      expect(loader).toHaveBeenCalledTimes(1);
      shared.failing = true;
      for (let i = 0; i < 10; i++) await c.invalidateTags(['x']); // trips the breaker
      await c.getOrLoad('sec.ns', ['k'], loader);
      await c.getOrLoad('sec.ns', ['k'], loader);
      expect(loader.mock.calls.length).toBeGreaterThanOrEqual(3);
      expect(c.stats().namespaces['sec.ns'].bypass).toBeGreaterThan(0);
    });

    it('strict namespaces do not trust local tag versions they could not refresh', async () => {
      const shared = new FakeSharedStore(now);
      const c = make({
        l2: shared,
        tagSyncMs: 0,
        policies: {
          'sec.ns': { ttlMs: 5000, jitter: 0, strict: true, l2: false },
        },
      });
      const loader = jest.fn().mockResolvedValue('row');
      await c.getOrLoad('sec.ns', ['k'], loader, { tags: ['p'] });
      shared.failing = true; // breaker still closed: this lookup tries and fails to confirm tags
      await c.getOrLoad('sec.ns', ['k'], loader, { tags: ['p'] });
      expect(loader).toHaveBeenCalledTimes(2);
    });
  });

  describe('negative caching', () => {
    it('does not cache null by default, caches it briefly when asked', async () => {
      const c = make();
      const miss = jest.fn().mockResolvedValue(null);
      await c.getOrLoad('test.ns', ['k'], miss);
      await c.getOrLoad('test.ns', ['k'], miss);
      expect(miss).toHaveBeenCalledTimes(2);
      await c.getOrLoad('test.ns', ['n'], miss, { negativeTtlMs: 200 });
      expect(
        await c.getOrLoad('test.ns', ['n'], miss, { negativeTtlMs: 200 }),
      ).toBeNull();
      expect(miss).toHaveBeenCalledTimes(3);
      t += 201;
      await c.getOrLoad('test.ns', ['n'], miss, { negativeTtlMs: 200 });
      expect(miss).toHaveBeenCalledTimes(4);
    });

    it('preserves undefined vs null', async () => {
      const c = make();
      const u = jest.fn().mockResolvedValue(undefined);
      await c.getOrLoad('test.ns', ['u'], u, { negativeTtlMs: 500 });
      expect(
        await c.getOrLoad('test.ns', ['u'], u, { negativeTtlMs: 500 }),
      ).toBeUndefined();
    });
  });

  describe('switches', () => {
    it('is a pass-through when disabled', async () => {
      const c = CacheService.disabled();
      const loader = jest.fn().mockResolvedValue(1);
      await c.getOrLoad('test.ns', ['k'], loader);
      await c.getOrLoad('test.ns', ['k'], loader);
      expect(loader).toHaveBeenCalledTimes(2);
      expect(c.hasSharedStore()).toBe(false);
    });

    it('CACHE_TTL_<NS>_MS=0 turns one namespace off', async () => {
      process.env.CACHE_TTL_TEST_NS_MS = '0';
      const c = new CacheService({ now, l2: null });
      const loader = jest.fn().mockResolvedValue(1);
      await c.getOrLoad('test.ns', ['k'], loader);
      await c.getOrLoad('test.ns', ['k'], loader);
      expect(loader).toHaveBeenCalledTimes(2);
    });

    it('the principal cache is off by default without a shared store, on with one', async () => {
      const off = new CacheService({ now, l2: null });
      const loader = jest.fn().mockResolvedValue({ id: 'u1' });
      await off.getOrLoad('auth.principal', ['u1'], loader);
      await off.getOrLoad('auth.principal', ['u1'], loader);
      expect(loader).toHaveBeenCalledTimes(2);

      const on = new CacheService({ now, l2: new FakeSharedStore(now) });
      const loader2 = jest.fn().mockResolvedValue({ id: 'u1' });
      await on.getOrLoad('auth.principal', ['u1'], loader2);
      await on.getOrLoad('auth.principal', ['u1'], loader2);
      expect(loader2).toHaveBeenCalledTimes(1);
    });
  });

  describe('keys', () => {
    it('escapes separators so parts cannot collide or inject', () => {
      const c = make();
      expect(c.buildKey('ns', ['a:b', 'c'])).not.toBe(
        c.buildKey('ns', ['a', 'b:c']),
      );
      expect(c.buildKey('ns', ['x y\nz'])).not.toMatch(/[\s]/);
      expect(c.buildKey('ns', [null, undefined])).toMatch(/:~:~$/);
    });

    it('collapses very long keys to a fixed-size hash, deterministically', () => {
      const c = make();
      const k1 = c.buildKey('ns', ['x'.repeat(1000)]);
      expect(k1.length).toBeLessThan(120);
      expect(k1).toBe(c.buildKey('ns', ['x'.repeat(1000)]));
      expect(k1).not.toBe(c.buildKey('ns', ['x'.repeat(999) + 'y']));
    });

    it('the schema version is part of the key', () => {
      expect(make({ schemaVersion: '1' }).buildKey('ns', ['a'])).not.toBe(
        make({ schemaVersion: '2' }).buildKey('ns', ['a']),
      );
    });
  });

  describe('shared counters', () => {
    it('incrWindow uses the shared store, null without one', async () => {
      expect(await make().incrWindow('k', 1000)).toBeNull();
      const c = make({ l2: new FakeSharedStore(now) });
      expect((await c.incrWindow('k', 1000))!.count).toBe(1);
      expect((await c.incrWindow('k', 1000))!.count).toBe(2);
      t += 1001;
      expect((await c.incrWindow('k', 1000))!.count).toBe(1);
    });

    it('returns null (caller falls back) when the store is down', async () => {
      const s = new FakeSharedStore(now);
      s.failing = true;
      expect(await make({ l2: s }).incrWindow('k', 1000)).toBeNull();
    });
  });
});
