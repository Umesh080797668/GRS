/**
 * Login throttles (Blueprint §3.1): IP, identifier (user code AND e-mail share a budget) and device.
 * Extracted from AuthService.login. Each function is a no-op when no rate limiter is configured.
 */
import type { RateLimitService } from '../config/rate-limit.service';

/** IP, identifier and device throttles that apply before the account is even looked up. */
export async function enforceLoginRateLimits(
  rl: RateLimitService | undefined,
  ctx: {
    type: string;
    value: string;
    cleanIp: string;
    cleanDeviceId: string | undefined;
    deviceSuffix: string;
  },
): Promise<void> {
  const { type, value, cleanIp, cleanDeviceId, deviceSuffix } = ctx;
  if (rl?.checkRateLimit) {
    // 1. IP-level rate limit: max 30 attempts per minute per IP
    const rlIp = await rl.checkRateLimit(`login:ip:${cleanIp}`, 30, 60);
    if (rlIp && !rlIp.allowed) {
      rl.throwThrottled(rlIp.retryAfter || 60);
    }

    // 2. Identifier-level rate limit keyed on ID and email plus device/IP per Blueprint §3.1
    if (type === 'email') {
      const rlEmail = await rl.checkRateLimit(
        `login:email:${value}${deviceSuffix}`,
        5,
        60,
      );
      if (rlEmail && !rlEmail.allowed) {
        rl.throwThrottled(rlEmail.retryAfter || 60);
      }
    }
    const rlId = await rl.checkRateLimit(
      `login:id:${value}${deviceSuffix}`,
      5,
      60,
    );
    if (rlId && !rlId.allowed) {
      rl.throwThrottled(rlId.retryAfter || 60);
    }

    // 3. Device-level rate limit per Blueprint §3.1 (max 10 attempts per minute per device)
    if (cleanDeviceId) {
      const rlDevice = await rl.checkRateLimit(
        `login:device:${cleanDeviceId}`,
        10,
        60,
      );
      if (rlDevice && !rlDevice.allowed) {
        rl.throwThrottled(rlDevice.retryAfter || 60);
      }
    }
  }
}

/** Throttles keyed on the *other* identifier of the account, so e-mail and user code share one budget. */
export async function enforceProfileRateLimits(
  rl: RateLimitService | undefined,
  profile: { userCode: string | null; email: string | null },
  type: string,
  deviceSuffix: string,
): Promise<void> {
  if (profile && rl?.checkRateLimit) {
    if (type === 'email' && profile.userCode) {
      const rlCode = await rl.checkRateLimit(
        `login:id:${profile.userCode}${deviceSuffix}`,
        5,
        60,
      );
      if (rlCode && !rlCode.allowed) {
        rl.throwThrottled(rlCode.retryAfter || 60);
      }
    } else if (type === 'code' && profile.email) {
      const rlEmail = await rl.checkRateLimit(
        `login:email:${profile.email.toLowerCase()}${deviceSuffix}`,
        5,
        60,
      );
      if (rlEmail && !rlEmail.allowed) {
        rl.throwThrottled(rlEmail.retryAfter || 60);
      }
    }
  }
}
