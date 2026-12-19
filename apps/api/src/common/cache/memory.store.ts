/**
 * L1: bounded in-process cache. Map insertion order is used as the LRU list
 * (a read re-inserts the key at the tail; eviction removes from the head).
 * Values are stored as serialized strings so callers can never mutate a shared object
 * and the memory budget can be accounted in bytes.
 */
interface Entry {
  value: string;
  expiresAt: number;
  size: number;
}

export class MemoryStore {
  private readonly map = new Map<string, Entry>();
  private bytes = 0;
  private evicted = 0;
  private lastPrune = 0;

  constructor(
    readonly maxEntries = 5000,
    readonly maxBytes = 32 * 1024 * 1024,
    private readonly now: () => number = Date.now,
  ) { }

  get size(): number {
    return this.map.size;
  }
  get byteSize(): number {
    return this.bytes;
  }
  get evictions(): number {
    return this.evicted;
  }

  get(key: string): string | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.expiresAt <= this.now()) {
      this.remove(key, e);
      return undefined;
    }
    // refresh recency
    this.map.delete(key);
    this.map.set(key, e);
    return e.value;
  }

  /** Remaining lifetime in ms, or 0 when absent/expired. */
  ttl(key: string): number {
    const e = this.map.get(key);
    if (!e) return 0;
    return Math.max(0, e.expiresAt - this.now());
  }

  set(key: string, value: string, ttlMs: number): void {
    if (ttlMs <= 0) return;
    const size = key.length + value.length; // UTF-16 code units: a close-enough budget unit
    if (size > this.maxBytes) return;
    const existing = this.map.get(key);
    if (existing) this.remove(key, existing);
    this.map.set(key, { value, expiresAt: this.now() + ttlMs, size });
    this.bytes += size;
    this.maybePrune();
    while (this.map.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      const e = this.map.get(oldest.value);
      if (e) this.remove(oldest.value, e);
      this.evicted++;
    }
  }

  delete(key: string): boolean {
    const e = this.map.get(key);
    if (!e) return false;
    this.remove(key, e);
    return true;
  }

  /** Deletes every key that starts with `prefix`; returns how many were removed. */
  deleteByPrefix(prefix: string): number {
    let n = 0;
    for (const [k, e] of this.map) {
      if (k.startsWith(prefix)) {
        this.remove(k, e);
        n++;
      }
    }
    return n;
  }

  clear(): void {
    this.map.clear();
    this.bytes = 0;
  }

  /** Drops expired entries (at most once per 30 s, amortized into writes). */
  private maybePrune(): void {
    const t = this.now();
    if (t - this.lastPrune < 30_000) return;
    this.lastPrune = t;
    for (const [k, e] of this.map) {
      if (e.expiresAt <= t) this.remove(k, e);
    }
  }

  private remove(key: string, e: Entry): void {
    this.map.delete(key);
    this.bytes -= e.size;
  }
}
