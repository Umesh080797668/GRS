/**
 * Pure policy rules for who may create which account, and where (Build Plan §5/§10, Decisions C8, C20, C23).
 * No I/O: callers load the team / GN / DS rows and pass them in. Extracted from AccountService.assertCanCreate so
 * every rule and error code can be unit-tested directly. Error codes and messages are part of the API contract.
 */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  canCreateRole,
  UserRole,
  type ScopeContext,
} from '../common/scope/scope.types';

export interface TargetTerritory {
  districtId?: string;
  dsId?: string;
  gnId?: string;
}

export interface ResolvedTerritory {
  districtId?: string;
  dsId?: string;
  gnId?: string;
  teamId?: string;
}

/** A team with its GN and DS (as loaded by `team.findUnique({ include: { gn: { include: { ds: true } } } })`). */
export interface TeamWithTerritory {
  id: string;
  gnId: string;
  gn: { dsId: string; ds: { districtId: string } };
}

export interface GnWithTerritory {
  dsId: string;
  ds: { districtId: string };
}

export interface DsWithTerritory {
  id: string;
  districtId: string;
}

/** Step 1 — the role-creation matrix. */
export function assertCreatorMayCreateRole(
  creator: ScopeContext,
  targetRole: UserRole,
): void {
  if (!canCreateRole(creator.role, targetRole)) {
    throw new ForbiddenException({
      code: 'CANNOT_CREATE_ROLE',
      message: `Role ${creator.role} is not permitted to create ${targetRole}`,
    });
  }
}

/** Step 2 — fail closed: non-national creators must themselves have an area scope. */
export function assertCreatorHasAreaScope(creator: ScopeContext): void {
  if (creator.role === UserRole.cdc_secretary) {
    if (!creator.teamId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_TEAM',
        message: 'CDC Secretary must have an assigned team to create accounts',
      });
    }
  } else if (creator.role === UserRole.sda) {
    if (!creator.dsId || !creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DS',
        message:
          'SDA must have an assigned DS division and district to create accounts',
      });
    }
  } else if (creator.role === UserRole.dc) {
    if (!creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message: 'DC must have an assigned district to create accounts',
      });
    }
  }
}

/** Step 3 — a team member defaults to the creator's own team when none is given. */
export function effectiveTeamIdFor(
  creator: ScopeContext,
  targetRole: UserRole,
  targetTeamId?: string,
): string | undefined {
  return (
    targetTeamId ||
    (targetRole === UserRole.team_member
      ? creator.teamId || undefined
      : undefined)
  );
}

/** Step 4 — explicitly requested territory must lie inside the creator's own territory. */
export function assertTargetWithinCreatorScope(
  creator: ScopeContext,
  target: TargetTerritory,
  effectiveTeamId: string | undefined,
): void {
  if (creator.role === UserRole.cdc_secretary) {
    if (effectiveTeamId && effectiveTeamId !== creator.teamId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_TEAM',
        message: 'CDC Secretary can only create members for their own team',
      });
    }
    if (target.gnId && creator.gnId && target.gnId !== creator.gnId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_GN',
        message:
          'CDC Secretary can only create members in their own GN division',
      });
    }
    if (target.dsId && creator.dsId && target.dsId !== creator.dsId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DS',
        message:
          'CDC Secretary can only create members in their own DS division',
      });
    }
    if (
      target.districtId &&
      creator.districtId &&
      target.districtId !== creator.districtId
    ) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message: 'CDC Secretary can only create members in their own district',
      });
    }
  } else if (creator.role === UserRole.dc) {
    if (target.districtId && target.districtId !== creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message: 'DC can only create accounts within their assigned district',
      });
    }
  } else if (creator.role === UserRole.sda) {
    if (target.districtId && target.districtId !== creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message: 'SDA can only create accounts within their assigned district',
      });
    }
    if (target.dsId && target.dsId !== creator.dsId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DS',
        message:
          'SDA can only create accounts within their assigned DS division',
      });
    }
  }
}

/**
 * Step 5 — the target role needs its own area at creation. Super Admin / Admin (national creators) may create
 * unassigned accounts when testing or pre-staging.
 */
export function assertTargetAreaComplete(
  creator: ScopeContext,
  targetRole: UserRole,
  target: TargetTerritory,
  effectiveTeamId: string | undefined,
): void {
  const isNationalCreator =
    creator.role === UserRole.super_admin || creator.role === UserRole.admin;

  if (targetRole === UserRole.cdc_secretary) {
    if (!effectiveTeamId && !isNationalCreator) {
      throw new BadRequestException({
        code: 'TEAM_REQUIRED',
        message: 'Team assignment is required for CDC secretary (team leader)',
      });
    }
  } else if (targetRole === UserRole.team_member) {
    if (!effectiveTeamId && !isNationalCreator) {
      throw new BadRequestException({
        code: 'TEAM_REQUIRED',
        message: 'Team assignment is required for team members',
      });
    }
  } else if (targetRole === UserRole.sda && !isNationalCreator) {
    const effectiveDsId = target.dsId || creator.dsId;
    const effectiveDistrictId = target.districtId || creator.districtId;
    if (!effectiveDsId || !effectiveDistrictId) {
      throw new BadRequestException({
        code: 'DS_REQUIRED',
        message: 'DS division and district assignment are required for SDA',
      });
    }
  } else if (targetRole === UserRole.dc && !isNationalCreator) {
    const effectiveDistrictId = target.districtId || creator.districtId;
    if (!effectiveDistrictId) {
      throw new BadRequestException({
        code: 'DISTRICT_REQUIRED',
        message: 'District assignment is required for DC',
      });
    }
  }
}

/** Team branch — creator territory vs the team's, then target consistency; returns the resolved territory. */
export function resolveTeamTerritory(
  creator: ScopeContext,
  target: TargetTerritory,
  team: TeamWithTerritory,
  effectiveTeamId: string,
): ResolvedTerritory {
  if (creator.role === UserRole.dc) {
    if (!creator.districtId || team.gn.ds.districtId !== creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message:
          'DC cannot create accounts for a team outside their assigned district',
      });
    }
  }

  if (creator.role === UserRole.sda) {
    if (!creator.districtId || team.gn.ds.districtId !== creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message:
          'SDA cannot create accounts for a team outside their assigned district',
      });
    }
    if (!creator.dsId || team.gn.dsId !== creator.dsId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DS',
        message:
          'SDA cannot create accounts for a team outside their assigned DS division',
      });
    }
  }

  if (creator.role === UserRole.cdc_secretary) {
    if (!creator.teamId || team.id !== creator.teamId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_TEAM',
        message: 'CDC Secretary can only create members for their own team',
      });
    }
  }

  // Consistency checks: districtId and dsId and gnId must match the team
  if (target.districtId && target.districtId !== team.gn.ds.districtId) {
    throw new BadRequestException({
      code: 'TERRITORY_MISMATCH',
      message: 'Target district does not match the team district',
    });
  }
  if (target.dsId && target.dsId !== team.gn.dsId) {
    throw new BadRequestException({
      code: 'TERRITORY_MISMATCH',
      message: 'Target DS division does not match the team DS division',
    });
  }
  if (target.gnId && target.gnId !== team.gnId) {
    throw new BadRequestException({
      code: 'TERRITORY_MISMATCH',
      message: 'Target GN division does not match the team GN division',
    });
  }

  return {
    districtId:
      target.districtId ||
      team.gn.ds.districtId ||
      creator.districtId ||
      undefined,
    dsId: target.dsId || team.gn.dsId || creator.dsId || undefined,
    gnId: target.gnId || team.gnId || creator.gnId || undefined,
    teamId: effectiveTeamId,
  };
}

/** GN branch — creator territory vs the GN's, then target consistency. */
export function resolveGnTerritory(
  creator: ScopeContext,
  target: TargetTerritory & { gnId: string },
  gn: GnWithTerritory,
): ResolvedTerritory {
  if (creator.role === UserRole.dc) {
    if (!creator.districtId || gn.ds.districtId !== creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message:
          'DC cannot create accounts in a GN division outside their district',
      });
    }
  }

  if (creator.role === UserRole.sda) {
    if (!creator.districtId || gn.ds.districtId !== creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message: 'SDA cannot create accounts outside their district',
      });
    }
    if (!creator.dsId || gn.dsId !== creator.dsId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DS',
        message:
          'SDA cannot create accounts in a GN division outside their DS division',
      });
    }
  }

  if (target.districtId && target.districtId !== gn.ds.districtId) {
    throw new BadRequestException({
      code: 'TERRITORY_MISMATCH',
      message: 'Target district does not match the GN division',
    });
  }
  if (target.dsId && target.dsId !== gn.dsId) {
    throw new BadRequestException({
      code: 'TERRITORY_MISMATCH',
      message: 'Target DS division does not match the GN division',
    });
  }

  return {
    districtId:
      target.districtId || gn.ds.districtId || creator.districtId || undefined,
    dsId: target.dsId || gn.dsId || creator.dsId || undefined,
    gnId: target.gnId,
    teamId: undefined,
  };
}

/** DS branch — creator territory vs the DS's, then target consistency. */
export function resolveDsTerritory(
  creator: ScopeContext,
  target: TargetTerritory & { dsId: string },
  ds: DsWithTerritory,
): ResolvedTerritory {
  if (creator.role === UserRole.dc) {
    if (!creator.districtId || ds.districtId !== creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message:
          'DC cannot create accounts in a DS division outside their district',
      });
    }
  }

  if (creator.role === UserRole.sda) {
    if (!creator.districtId || ds.districtId !== creator.districtId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DISTRICT',
        message: 'SDA cannot create accounts outside their district',
      });
    }
    if (!creator.dsId || ds.id !== creator.dsId) {
      throw new ForbiddenException({
        code: 'OUT_OF_SCOPE_DS',
        message: 'SDA cannot create accounts outside their DS division',
      });
    }
  }

  if (target.districtId && target.districtId !== ds.districtId) {
    throw new BadRequestException({
      code: 'TERRITORY_MISMATCH',
      message: 'Target district does not match the DS division',
    });
  }

  return {
    districtId:
      target.districtId || ds.districtId || creator.districtId || undefined,
    dsId: target.dsId,
    gnId: undefined,
    teamId: undefined,
  };
}

/** District branch (no deeper area requested). */
export function resolveDistrictTerritory(
  creator: ScopeContext,
  targetDistrictId: string,
): ResolvedTerritory {
  if (
    creator.role === UserRole.dc &&
    (!creator.districtId || targetDistrictId !== creator.districtId)
  ) {
    throw new ForbiddenException({
      code: 'OUT_OF_SCOPE_DISTRICT',
      message: 'DC cannot create accounts outside their assigned district',
    });
  }
  if (
    creator.role === UserRole.sda &&
    (!creator.districtId || targetDistrictId !== creator.districtId)
  ) {
    throw new ForbiddenException({
      code: 'OUT_OF_SCOPE_DISTRICT',
      message: 'SDA cannot create accounts outside their assigned district',
    });
  }

  return {
    districtId: targetDistrictId,
    dsId: creator.dsId || undefined,
    gnId: creator.gnId || undefined,
    teamId: undefined,
  };
}

/** No area requested at all: inherit the creator's own territory. */
export function inheritCreatorTerritory(
  creator: ScopeContext,
  effectiveTeamId: string | undefined,
): ResolvedTerritory {
  return {
    districtId: creator.districtId || undefined,
    dsId: creator.dsId || undefined,
    gnId: creator.gnId || undefined,
    teamId: effectiveTeamId,
  };
}
