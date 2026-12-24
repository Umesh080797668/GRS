import { UserRole } from '../common/scope/scope.types';
import { formatRoleName } from './role-label';

describe('formatRoleName', () => {
  it.each([
    [UserRole.cdc_secretary, 'CDC Secretary'],
    [UserRole.team_member, 'Team Member'],
    [UserRole.sda, 'SDA'],
    [UserRole.dc, 'DC'],
    [UserRole.cg, 'CG'],
    [UserRole.admin, 'Admin'],
    [UserRole.super_admin, 'Super Admin'],
  ])('%s -> %s', (role, label) => {
    expect(formatRoleName(role)).toBe(label);
  });
  it('falls back to "User" for unknown roles', () => {
    expect(formatRoleName('mystery' as UserRole)).toBe('User');
  });
});
