/* eslint-disable @typescript-eslint/require-await -- async to match the SharedCacheStore contract */
import { SharedCacheStore } from './cache.types';

/** In-memory SharedCacheStore for tests: simulates one Redis shared by several "instances". */
export class FakeSharedStore implements SharedCacheStore {
  readonly name = 'fake';
  failing = false;
  calls = { get: 0, mget: 0, set: 0, del: 0, incr: 0 };
  readonly data = new Map<string, { v: string; exp: number }>();
  private counters = new Map<string, { n: number; exp: number }>();

  constructor(private readonly now: () => number = Date.now) { }

  private guard() {
    if (this.failing) throw new Error('fake store down');
  }
  private live(key: string): string | null {
    const e = this.data.get(key);
    if (!e) return null;
    if (e.exp <= this.now()) {
      this.data.delete(key);
      return null;
    }
    return e.v;
  }
  async get(key: string) {
    this.calls.get++;
    this.guard();
    return this.live(key);
  }
  async mget(keys: string[]) {
    this.calls.mget++;
    this.guard();
    return keys.map((k) => this.live(k));
  }
  async set(key: string, value: string, ttlMs: number) {
    this.calls.set++;
    this.guard();
    this.data.set(key, { v: value, exp: this.now() + ttlMs });
  }
  async del(keys: string[]) {
    this.calls.del++;
    this.guard();
    keys.forEach((k) => this.data.delete(k));
  }
  async incrWindow(key: string, windowMs: number) {
    this.calls.incr++;
    this.guard();
    const t = this.now();
    let c = this.counters.get(key);
    if (!c || c.exp <= t) c = { n: 0, exp: t + windowMs };
    c.n++;
    this.counters.set(key, c);
    return { count: c.n, ttlMs: c.exp - t };
  }
  async ping() {
    return !this.failing;
  }
}
