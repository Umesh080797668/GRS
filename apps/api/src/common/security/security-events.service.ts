import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { securityEventsTotal } from '../observability/metrics';

export type SecurityEventType =
  | 'login_failed'
  | 'account_locked'
  | 'login_new_device'
  | 'refresh_token_reuse'
  | 'mfa_enrolled'
  | 'mfa_verified'
  | 'mfa_failed'
  | 'mfa_recovery_used'
  | 'session_revoked'
  | 'password_changed'
  | 'email_change_requested'
  | 'password_breached_rejected'
  | 'idempotency_conflict'
  | 'rate_limited'
  | 'dsar_export'
  | 'dsar_erase'
  | 'retention_anonymise'
  | 'mfa_reset'
  | 'device_command_issued'
  | 'device_command_acked'
  | 'device_integrity_flagged';

export interface SecurityEventInput {
  type: SecurityEventType;
  profileId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  meta?: Record<string, unknown>;
}

/**
 * Append-only security event log. Rows are chained into the tamper-evident
 * audit ledger by a database trigger (migration 18). Never stores tokens,
 * passwords or personal record content, and never throws into the request.
 */
@Injectable()
export class SecurityEventsService {
  private readonly logger = new Logger(SecurityEventsService.name);

  constructor(private readonly prisma: PrismaService) { }

  async record(event: SecurityEventInput): Promise<void> {
    securityEventsTotal.inc({ type: event.type });
    try {
      await this.prisma.securityEvent.create({
        data: {
          profileId: event.profileId ?? null,
          eventType: event.type,
          ip: event.ip ? String(event.ip).slice(0, 45) : null,
          userAgent: event.userAgent ? String(event.userAgent).slice(0, 200) : null,
          meta: (event.meta ?? {}) as object,
        },
      });
    } catch (err) {
      this.logger.warn(
        `Security event ${event.type} not stored: ${err instanceof Error ? err.message.slice(0, 160) : 'unknown'}`,
      );
    }
  }
}
