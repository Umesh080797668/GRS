/**
 * Pure rules for bulk account creation (Build Plan §5.4, Decisions C8 and C20). No I/O. Extracted from
 * AccountService.createBulkAccounts so each rule and error code is unit-testable.
 */
import { BadRequestException } from '@nestjs/common';
import { GrsValidators } from '../common/validators/grs-validators';
import { UserRole } from '../common/scope/scope.types';
import { errorCode, errorMessage } from '../common/util/errors';

export const MAX_BULK_ACCOUNTS = 100;

export interface BulkMemberInput {
  fullName?: string;
  phoneE164?: string;
  preferredLanguage?: string;
}

export interface PlannedMember {
  fullName: string;
  phoneE164: string | undefined;
  preferredLanguage: string;
}

/** Request-shape rules that need no database. */
export function assertBulkRequestValid(request: {
  role: UserRole;
  teamId?: string;
  count: number;
  members?: unknown[];
}): void {
  const { count } = request;
  if (count < 1 || count > MAX_BULK_ACCOUNTS) {
    throw new BadRequestException({
      code: 'INVALID_COUNT',
      message: `Bulk account creation must be between 1 and ${MAX_BULK_ACCOUNTS} accounts`,
    });
  }

  if (
    request.role === UserRole.cdc_secretary &&
    request.teamId &&
    count !== 1
  ) {
    throw new BadRequestException({
      code: 'INVALID_COUNT',
      message:
        'CDC secretary account creation for a specific team must have a count of exactly 1',
    });
  }

  if (request.members && request.members.length > count) {
    throw new BadRequestException({
      code: 'MEMBERS_EXCEED_COUNT',
      message: `Members list length (${request.members.length}) exceeds the requested count (${count})`,
    });
  }
}

/**
 * Names, phone numbers and languages for `count` accounts. A member without a name becomes "<Role label> <n>"; phones are
 * normalised to E.164 (a bad one fails the whole request, naming the member); the language defaults to Sinhala.
 */
export function planBulkMembers(
  members: BulkMemberInput[] | undefined,
  count: number,
  roleLabel: string,
): PlannedMember[] {
  const planned: PlannedMember[] = [];
  for (let i = 0; i < count; i++) {
    const info = members && members[i];
    const fullName = info?.fullName?.trim() || `${roleLabel} ${i + 1}`;
    let phoneE164: string | undefined = undefined;
    if (info?.phoneE164 && info.phoneE164.trim().length > 0) {
      const res = GrsValidators.normalizePhone(info.phoneE164);
      if (!res.isValid) {
        throw new BadRequestException({
          code: 'INVALID_PHONE_NUMBER',
          message: `Invalid phone number for member ${i + 1}: ${info.phoneE164}`,
        });
      }
      phoneE164 = res.value!;
    }
    planned.push({
      fullName,
      phoneE164,
      preferredLanguage: info?.preferredLanguage || 'si',
    });
  }
  return planned;
}

/** True when a failed insert collided on the generated user code (retry with a fresh code). */
export function isUserCodeConflict(err: unknown): boolean {
  if (errorCode(err) === 'P2002') return true;
  const message = errorMessage(err);
  return (
    message.includes('user_code') ||
    message.includes('userCode') ||
    message.includes('Unique constraint')
  );
}
