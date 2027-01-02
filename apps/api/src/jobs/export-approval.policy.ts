/**
 * Who may approve an export, and whether its requester may still have it. Pure functions: no database.
 *
 * Approval needs somebody else, of a higher rank, whose area holds everything in the file. A super admin has no
 * higher rank, so their requests are decided by a different super admin.
 */
import { getRoleRank, ScopeContext, UserRole } from '../common/scope/scope.types';

export interface ExportArea {
  /** Both empty for a national export. */
  districtId?: string | null;
  dsId?: string | null;
}

export function canDecideExport(
  approver: ScopeContext,
  requesterId: string,
  requesterRole: UserRole,
  area: ExportArea,
): boolean {
  if (approver.userId === requesterId) return false;

  const outranks =
    getRoleRank(approver.role) > getRoleRank(requesterRole) ||
    (approver.role === UserRole.super_admin &&
      requesterRole === UserRole.super_admin);
  if (!outranks) return false;

  switch (approver.role) {
    case UserRole.super_admin:
    case UserRole.admin:
    case UserRole.cg:
      return true;
    case UserRole.dc:
      return Boolean(approver.districtId) && area.districtId === approver.districtId;
    case UserRole.sda:
      return Boolean(approver.dsId) && area.dsId === approver.dsId;
    default:
      return false;
  }
}

/** False once the requester is inactive, changed role, or no longer holds the area in the request. */
export function requesterStillCovers(
  profile: {
    role: UserRole;
    isActive: boolean;
    districtId?: string | null;
    dsId?: string | null;
    gnId?: string | null;
  },
  filters: { callerRole?: UserRole; districtId?: string; dsId?: string; gnId?: string },
  heldGnIds: string[] = [],
): boolean {
  if (!profile.isActive) return false;
  if (filters.callerRole && filters.callerRole !== profile.role) return false;
  switch (profile.role) {
    case UserRole.cdc_secretary:
      return Boolean(filters.gnId) && (profile.gnId === filters.gnId || heldGnIds.includes(filters.gnId!));
    case UserRole.sda:
      return Boolean(filters.dsId) && profile.dsId === filters.dsId;
    case UserRole.dc:
      return Boolean(filters.districtId) && profile.districtId === filters.districtId;
    case UserRole.team_member:
      return false;
    default:
      return true;
  }
}
