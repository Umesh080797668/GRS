import { MemoryStore } from './memory.store';
import { CircuitBreaker } from './circuit-breaker';

describe('MemoryStore (L1)', () => {
  let t: number;
  const now = () => t;
  beforeEach(() => (t = 1_000));

  it('returns a value until it expires, then drops it', () => {
    const s = new MemoryStore(10, 1_000_000, now);
    s.set('a', 'x', 100);
    expect(s.get('a')).toBe('x');
    t += 99;
    expect(s.get('a')).toBe('x');
    t += 1;
    expect(s.get('a')).toBeUndefined();
    expect(s.size).toBe(0);
    expect(s.byteSize).toBe(0);
  });

  it('evicts least-recently-used entries beyond maxEntries', () => {
    const s = new MemoryStore(3, 1_000_000, now);
    s.set('a', '1', 1000);
    s.set('b', '2', 1000);
    s.set('c', '3', 1000);
    s.get('a'); // a is now most recent
    s.set('d', '4', 1000); // evicts b (oldest untouched)
    expect(s.get('b')).toBeUndefined();
    expect(s.get('a')).toBe('1');
    expect(s.get('c')).toBe('3');
    expect(s.get('d')).toBe('4');
    expect(s.evictions).toBe(1);
  });

  it('enforces the byte budget and refuses a single oversized value', () => {
    const s = new MemoryStore(100, 50, now);
    s.set('big', 'x'.repeat(200), 1000);
    expect(s.get('big')).toBeUndefined();
    s.set('k1', 'x'.repeat(20), 1000);
    s.set('k2', 'y'.repeat(20), 1000);
    s.set('k3', 'z'.repeat(20), 1000); // pushes total over 50 -> oldest evicted
    expect(s.get('k1')).toBeUndefined();
    expect(s.byteSize).toBeLessThanOrEqual(50);
  });

  it('overwrite keeps byte accounting exact', () => {
    const s = new MemoryStore(10, 1_000_000, now);
    s.set('k', 'aaaa', 1000);
    s.set('k', 'bb', 1000);
    expect(s.byteSize).toBe('k'.length + 2);
    expect(s.delete('k')).toBe(true);
    expect(s.byteSize).toBe(0);
  });

  it('deleteByPrefix removes only matching keys', () => {
    const s = new MemoryStore(10, 1_000_000, now);
    s.set('ns:a', '1', 1000);
    s.set('ns:b', '2', 1000);
    s.set('other', '3', 1000);
    expect(s.deleteByPrefix('ns:')).toBe(2);
    expect(s.get('other')).toBe('3');
  });

  it('ignores non-positive TTLs', () => {
    const s = new MemoryStore(10, 1_000_000, now);
    s.set('a', 'x', 0);
    expect(s.get('a')).toBeUndefined();
  });
});

describe('CircuitBreaker', () => {
  it('opens after the threshold, allows one probe after the cooldown, closes on success', () => {
    let t = 0;
    const b = new CircuitBreaker(3, 1000, () => t);
    expect(b.state).toBe('closed');
    b.failure();
    b.failure();
    expect(b.allow()).toBe(true);
    b.failure();
    expect(b.state).toBe('open');
    expect(b.allow()).toBe(false);
    t += 1000;
    expect(b.state).toBe('half_open');
    expect(b.allow()).toBe(true); // the probe
    expect(b.allow()).toBe(false); // only one at a time
    b.success();
    expect(b.state).toBe('closed');
  });

  it('a failed probe re-opens for a full cooldown', () => {
    let t = 0;
    const b = new CircuitBreaker(1, 1000, () => t);
    b.failure();
    t += 1000;
    expect(b.allow()).toBe(true);
    b.failure();
    expect(b.state).toBe('open');
    t += 999;
    expect(b.state).toBe('open');
  });
});
