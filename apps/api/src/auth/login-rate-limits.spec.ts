import type { RateLimitService } from '../config/rate-limit.service';
import {
  enforceLoginRateLimits,
  enforceProfileRateLimits,
} from './login-rate-limits';

class FakeLimiter {
  calls: Array<{ key: string; limit: number; windowSec: number }> = [];
  blocked = new Map<string, number>(); // key -> retryAfter
  throttled: number[] = [];

  checkRateLimit = (key: string, limit: number, windowSec: number) => {
    this.calls.push({ key, limit, windowSec });
    const retryAfter = this.blocked.get(key);
    return Promise.resolve(
      retryAfter === undefined
        ? { allowed: true }
        : { allowed: false, retryAfter },
    );
  };

  throwThrottled = (retryAfter: number): never => {
    this.throttled.push(retryAfter);
    throw new Error(`throttled:${retryAfter}`);
  };
}

const asService = (f: FakeLimiter) => f as unknown as RateLimitService;
const ctx = {
  type: 'code',
  value: 'GRS0123456789',
  cleanIp: '10.0.0.1',
  cleanDeviceId: 'dev-1',
  deviceSuffix: ':dev-1',
};

describe('enforceLoginRateLimits', () => {
  it('checks IP (30/min), identifier (5/min) and device (10/min) budgets in that order', async () => {
    const f = new FakeLimiter();
    await enforceLoginRateLimits(asService(f), ctx);
    expect(f.calls).toEqual([
      { key: 'login:ip:10.0.0.1', limit: 30, windowSec: 60 },
      { key: 'login:id:GRS0123456789:dev-1', limit: 5, windowSec: 60 },
      { key: 'login:device:dev-1', limit: 10, windowSec: 60 },
    ]);
  });

  it('adds an e-mail budget for e-mail logins and skips the device budget without a device id', async () => {
    const f = new FakeLimiter();
    await enforceLoginRateLimits(asService(f), {
      ...ctx,
      type: 'email',
      value: 'a@b.co',
      cleanDeviceId: undefined,
      deviceSuffix: ':10.0.0.1',
    });
    expect(f.calls.map((c) => c.key)).toEqual([
      'login:ip:10.0.0.1',
      'login:email:a@b.co:10.0.0.1',
      'login:id:a@b.co:10.0.0.1',
    ]);
  });

  it("throttles with the limiter's retry-after (default 60 when absent)", async () => {
    const f = new FakeLimiter();
    f.blocked.set('login:ip:10.0.0.1', 17);
    await expect(enforceLoginRateLimits(asService(f), ctx)).rejects.toThrow(
      'throttled:17',
    );
    const g = new FakeLimiter();
    g.blocked.set('login:device:dev-1', 0);
    await expect(enforceLoginRateLimits(asService(g), ctx)).rejects.toThrow(
      'throttled:60',
    );
  });

  it('is a no-op without a rate limiter', async () => {
    await expect(
      enforceLoginRateLimits(undefined, ctx),
    ).resolves.toBeUndefined();
  });
});

describe('enforceProfileRateLimits', () => {
  it("an e-mail login also spends the account's user-code budget", async () => {
    const f = new FakeLimiter();
    await enforceProfileRateLimits(
      asService(f),
      { userCode: 'GRS0123456789', email: 'a@b.co' },
      'email',
      ':dev-1',
    );
    expect(f.calls).toEqual([
      { key: 'login:id:GRS0123456789:dev-1', limit: 5, windowSec: 60 },
    ]);
  });

  it('a code login also spends the lower-cased e-mail budget', async () => {
    const f = new FakeLimiter();
    await enforceProfileRateLimits(
      asService(f),
      { userCode: 'GRS0123456789', email: 'Mixed@Case.CO' },
      'code',
      ':dev-1',
    );
    expect(f.calls).toEqual([
      { key: 'login:email:mixed@case.co:dev-1', limit: 5, windowSec: 60 },
    ]);
  });

  it('does nothing when the account has no counterpart identifier', async () => {
    const f = new FakeLimiter();
    await enforceProfileRateLimits(
      asService(f),
      { userCode: 'GRS0123456789', email: null },
      'code',
      ':x',
    );
    expect(f.calls).toEqual([]);
  });

  it('throttles when the counterpart budget is spent', async () => {
    const f = new FakeLimiter();
    f.blocked.set('login:id:GRS0123456789:dev-1', 9);
    await expect(
      enforceProfileRateLimits(
        asService(f),
        { userCode: 'GRS0123456789', email: 'a@b.co' },
        'email',
        ':dev-1',
      ),
    ).rejects.toThrow('throttled:9');
  });
});
