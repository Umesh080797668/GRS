import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { ScopeContext, UserRole } from '../common/scope/scope.types';

/** SDA modules are strictly limited to the signed-in SDA's own Divisional Secretariat. */
export function requireSdaDs(user: ScopeContext): string {
  if (user.role !== UserRole.sda && user.role !== UserRole.dc) {
    throw new ForbiddenException({
      code: 'SDA_ONLY',
      message: 'This resource is available to SDA (Level 3) accounts only',
    });
  }
  if (!user.dsId) {
    throw new ForbiddenException({
      code: 'OUT_OF_SCOPE_DS',
      message: 'SDA is not assigned to a DS division',
    });
  }
  return user.dsId;
}

/** Keeps only the calendar-date part of an ISO-8601 string (YYYY-MM-DD). */
export function toDateOnly(value: string): string {
  return value.slice(0, 10);
}

export function toDate(value?: string | null): Date | null {
  if (!value) return null;
  return new Date(`${toDateOnly(value)}T00:00:00.000Z`);
}

export function fmtDate(d?: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

/** Today's calendar date in Sri Lanka (YYYY-MM-DD). */
export function todayColombo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function badRequest(code: string, message: string): never {
  throw new BadRequestException({ code, message });
}
