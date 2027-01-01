/**
 * Pure rules for updating an account (Build Plan §5, Decisions C8 and C23). No I/O: callers load the new team and pass
 * it in. Extracted from AccountService.updateAccount so every rule and error code is unit-testable. Error codes and
 * messages are part of the API contract.
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { GrsValidators } from '../common/validators/grs-validators';
import { UserRole, type ScopeContext } from '../common/scope/scope.types';
import type { TeamWithTerritory } from './account-create-policy';

/** May `admin` move an account into `team`? Throws the matching OUT_OF_SCOPE_* error when not. */
export function assertMayAssignToTeam(
  admin: ScopeContext,
  teamId: string,
  team: TeamWithTerritory,
): void {
  if (admin.role === UserRole.cdc_secretary) {
    if (teamId !== admin.teamId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_TEAM',
        message: 'CDC Secretary can only assign accounts to their own team',
      });
    }
  } else if (admin.role === UserRole.sda) {
    if (admin.dsId && team.gn.dsId !== admin.dsId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DS',
        message:
          'SDA cannot assign accounts to a team outside their DS division',
      });
    }
    if (admin.districtId && team.gn.ds.districtId !== admin.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message: 'SDA cannot assign accounts to a team outside their district',
      });
    }
  } else if (admin.role === UserRole.dc) {
    if (admin.districtId && team.gn.ds.districtId !== admin.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message: 'DC cannot assign accounts to a team outside their district',
      });
    }
  }
}

/**
 * Normalises a phone number from an update request:
 * undefined = leave unchanged, empty/blank = clear it (null), otherwise E.164 or a 400.
 */
export function normalizeUpdatePhone(
  raw: string | null | undefined,
): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw && raw.trim().length > 0) {
    const res = GrsValidators.normalizePhone(raw);
    if (!res.isValid) {
      throw new BadRequestException({
        code: 'INVALID_PHONE_NUMBER',
        message: `Invalid phone number format: ${raw}`,
      });
    }
    return res.value!;
  }
  return null;
}

export interface ProfileUpdateInputDto {
  fullName?: string;
  /** `null` removes the account from its team. */
  teamId?: string | null;
  isActive?: boolean;
  preferredLanguage?: string;
}

/** Territory copied onto the profile when it moves to another team. */
export interface NewTeamTerritory {
  gnId?: string;
  dsId?: string;
  districtId?: string;
}

/**
 * The Prisma update for an account edit. Deactivating also bumps `tokenVersion` (kills live access tokens) and stamps who
 * did it; reactivating clears those stamps.
 */
export function buildProfileUpdateData(
  dto: ProfileUpdateInputDto,
  target: { teamId: string | null; isActive: boolean },
  normalizedPhoneE164: string | null | undefined,
  newTeam: NewTeamTerritory,
  adminUserId: string,
  now: Date = new Date(),
): Prisma.ProfileUpdateInput {
  const isTeamChanging =
    dto.teamId !== undefined && dto.teamId !== target.teamId;

  const data: Prisma.ProfileUpdateInput = {
    fullName: dto.fullName !== undefined ? dto.fullName.trim() : undefined,
    phoneE164:
      normalizedPhoneE164 !== undefined ? normalizedPhoneE164 : undefined,
    teamId: dto.teamId !== undefined ? dto.teamId : undefined,
    isActive: dto.isActive ?? undefined,
    preferredLanguage: dto.preferredLanguage ?? undefined,
  };

  // Leaving a team also removes the GN access that came with it.
  if (isTeamChanging && dto.teamId === null) data.gnId = null;

  if (isTeamChanging && dto.teamId) {
    if (newTeam.gnId) data.gnId = newTeam.gnId;
    if (newTeam.dsId) data.dsId = newTeam.dsId;
    if (newTeam.districtId) data.districtId = newTeam.districtId;
  }

  if (dto.isActive === false && target.isActive === true) {
    data.deactivatedAt = now;
    data.deactivatedBy = adminUserId;
    data.tokenVersion = { increment: 1 };
  } else if (dto.isActive === true && target.isActive === false) {
    data.deactivatedAt = null;
    data.deactivatedBy = null;
  }
  return data;
}
