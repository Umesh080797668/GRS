import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';

/**
 * Rejects passwords found in public breach corpuses using the free Have I Been
 * Pwned "range" API (k-anonymity: only the first 5 hex characters of the SHA-1
 * ever leave the server; the password and full hash are never sent).
 *
 *   PASSWORD_BREACH_CHECK = enforce (default) | warn | off
 *   PASSWORD_BREACH_API   = override endpoint (e.g. a self-hosted mirror)
 *
 * Network failures fail open so an outage never blocks a legitimate password change.
 */
@Injectable()
export class PasswordPolicyService {
  private readonly logger = new Logger(PasswordPolicyService.name);

  get mode(): 'enforce' | 'warn' | 'off' {
    const m = (process.env.PASSWORD_BREACH_CHECK || 'enforce').toLowerCase();
    return m === 'off' || m === 'warn' ? m : 'enforce';
  }

  /** Returns how many times the password appears in known breaches (0 when unknown). */
  async breachCount(password: string): Promise<number> {
    if (this.mode === 'off' || process.env.NODE_ENV === 'test') return 0;
    const sha1 = crypto.createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);
    const base = process.env.PASSWORD_BREACH_API || 'https://api.pwnedpasswords.com/range';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);
    try {
      const res = await fetch(`${base}/${prefix}`, {
        headers: { 'Add-Padding': 'true', 'User-Agent': 'grs-api' },
        signal: ctrl.signal,
      });
      if (!res.ok) return 0;
      const text = await res.text();
      for (const line of text.split('\n')) {
        const [hash, count] = line.trim().split(':');
        if (hash === suffix) return Number(count) || 0;
      }
      return 0;
    } catch (err) {
      this.logger.warn(`Breached-password check skipped: ${(err as Error).message}`);
      return 0;
    } finally {
      clearTimeout(timer);
    }
  }

  /** True when the password must be rejected. */
  async isBreached(password: string): Promise<boolean> {
    const count = await this.breachCount(password);
    if (count > 0 && this.mode === 'warn') {
      this.logger.warn('A password found in breach data was accepted (warn mode).');
      return false;
    }
    return count > 0;
  }
}
