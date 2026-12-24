import { UserRole } from '../common/scope/scope.types';

/** Human-readable role name used in credential e-mails. Extracted from account.service.ts. */
export function formatRoleName(role: UserRole): string {
  switch (role) {
    case UserRole.cdc_secretary:
      return 'CDC Secretary';
    case UserRole.team_member:
      return 'Team Member';
    case UserRole.sda:
      return 'SDA';
    case UserRole.dc:
      return 'DC';
    case UserRole.cg:
      return 'CG';
    case UserRole.admin:
      return 'Admin';
    case UserRole.super_admin:
      return 'Super Admin';
    default:
      return 'User';
  }
}
