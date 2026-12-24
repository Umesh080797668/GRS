/**
 * Role-based write-scope rules for POST /v1/sync/push (Build Plan §8.3, §10.3, Decision C23).
 * Pure: no I/O. Extracted from SyncService.pushRecords so each role/code combination is unit-testable.
 */
import { UserRole, type ScopeContext } from '../common/scope/scope.types';

export interface HouseholdScopeFields {
  districtId: string;
  dsId: string;
  gnId: string;
  teamId: string | null;
}

export interface ScopeRejection {
  code: string;
  message: string;
}

/**
 * May `user` write a client record into `household`? Returns null when allowed, otherwise the rejection.
 * Level 4 (cdc_secretary) is judged against every GN division currently assigned to the user (`assignedGns`).
 */
export function clientWriteScopeRejection(
  user: ScopeContext,
  household: HouseholdScopeFields,
  assignedGns: ReadonlySet<string>,
): ScopeRejection | null {
  switch (user.role) {
    case UserRole.team_member:
      // Level 5 (agent): strictly own team's households
      if (!user.teamId || household.teamId !== user.teamId) {
        return {
          code: 'HOUSEHOLD_OUT_OF_SCOPE',
          message: 'Household is outside caller team scope',
        };
      }
      return null;
    case UserRole.cdc_secretary:
      if (!assignedGns.has(household.gnId)) {
        return {
          code: 'HOUSEHOLD_OUT_OF_SCOPE',
          message: 'Household is outside caller assigned GN division scope',
        };
      }
      return null;
    case UserRole.sda:
      // Level 3: divisional scope
      if (!user.dsId || household.dsId !== user.dsId) {
        return {
          code: 'HOUSEHOLD_OUT_OF_SCOPE',
          message: 'Household is outside caller DS division scope',
        };
      }
      return null;
    case UserRole.dc:
      // Level 2: district scope
      if (!user.districtId || household.districtId !== user.districtId) {
        return {
          code: 'HOUSEHOLD_OUT_OF_SCOPE',
          message: 'Household is outside caller district scope',
        };
      }
      return null;
    case UserRole.super_admin:
    case UserRole.admin:
    case UserRole.cg:
      // Levels 00, 0, 1: national scope (any non-deleted household)
      return null;
    default:
      return {
        code: 'ROLE_UNAUTHORIZED',
        message: 'Role not authorized to push client records',
      };
  }
}

/**
 * May `user` mark `household` as finished? Same idea as above but with the finish-specific codes.
 *
 * NOTE (preserved behaviour): unlike client writes, a `sda` without a `dsId` or a `dc` without a `districtId`
 * is NOT rejected here. Flagged for review in docs/refactoring/large-services.md.
 */
export function finishedHouseholdScopeRejection(
  user: ScopeContext,
  household: HouseholdScopeFields,
  assignedGns: ReadonlySet<string>,
): (ScopeRejection & { status: 'forbidden' }) | null {
  switch (user.role) {
    case UserRole.team_member:
      if (
        !user.teamId ||
        !household.teamId ||
        household.teamId !== user.teamId
      ) {
        return {
          status: 'forbidden',
          code: 'OUT_OF_SCOPE_TEAM',
          message: 'Household is not assigned to your team',
        };
      }
      return null;
    case UserRole.cdc_secretary:
      if (!assignedGns.has(household.gnId)) {
        return {
          status: 'forbidden',
          code: 'OUT_OF_SCOPE_GN',
          message: 'Household is outside your assigned GN division',
        };
      }
      return null;
    case UserRole.sda:
      if (user.dsId && household.dsId !== user.dsId) {
        return {
          status: 'forbidden',
          code: 'OUT_OF_SCOPE_DS',
          message: 'Household is outside your division',
        };
      }
      return null;
    case UserRole.dc:
      if (user.districtId && household.districtId !== user.districtId) {
        return {
          status: 'forbidden',
          code: 'OUT_OF_SCOPE_DISTRICT',
          message: 'Household is outside your district',
        };
      }
      return null;
    default:
      return null;
  }
}
