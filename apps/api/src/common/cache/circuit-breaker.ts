export type CircuitState = 'closed' | 'open' | 'half_open';

/**
 * Small consecutive-failure circuit breaker protecting calls to the shared store.
 * While open, calls are skipped (the cache degrades to L1 / the loader) instead of every
 * request paying a timeout against a store that is down.
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private probing = false;

  constructor(
    private readonly threshold = 5,
    private readonly cooldownMs = 15_000,
    private readonly now: () => number = Date.now,
  ) { }

  get state(): CircuitState {
    if (this.failures < this.threshold) return 'closed';
    return this.now() - this.openedAt >= this.cooldownMs ? 'half_open' : 'open';
  }

  /** True when a call may proceed. In half-open state exactly one probe is allowed at a time. */
  allow(): boolean {
    const s = this.state;
    if (s === 'closed') return true;
    if (s === 'open') return false;
    if (this.probing) return false;
    this.probing = true;
    return true;
  }

  success(): void {
    this.failures = 0;
    this.probing = false;
  }

  failure(): void {
    this.failures++;
    this.probing = false;
    if (this.failures >= this.threshold) this.openedAt = this.now();
  }
}
