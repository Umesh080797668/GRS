import { ScopeContext, UserRole } from '../common/scope/scope.types';
import { canDecideExport, requesterStillCovers } from './export-approval.policy';
import { buildStamp, watermarkHeaderFooter } from './export-watermark';

const who = (role: UserRole, extra: Partial<ScopeContext> = {}): ScopeContext => ({ userId: 'approver', role, ...extra });
const area = { districtId: 'd1', dsId: 's1' };

describe('export approval policy', () => {
  it('needs somebody else of a higher rank covering the area', () => {
    const sda = who(UserRole.sda, { dsId: 's1' });
    expect(canDecideExport(sda, 'r', UserRole.cdc_secretary, area)).toBe(true);
    expect(canDecideExport(sda, 'approver', UserRole.cdc_secretary, area)).toBe(false);
    expect(canDecideExport(sda, 'r', UserRole.sda, area)).toBe(false);
    expect(canDecideExport(who(UserRole.sda, { dsId: 's2' }), 'r', UserRole.cdc_secretary, area)).toBe(false);
    expect(canDecideExport(who(UserRole.dc, { districtId: 'd1' }), 'r', UserRole.sda, area)).toBe(true);
    // A national export cannot be approved by an area role.
    expect(canDecideExport(who(UserRole.dc, { districtId: 'd1' }), 'r', UserRole.sda, {})).toBe(false);
  });

  it('has nobody decide a super admin request, which needs no approval', () => {
    expect(canDecideExport(who(UserRole.super_admin), 'r', UserRole.super_admin, {})).toBe(false);
    expect(canDecideExport(who(UserRole.admin), 'r', UserRole.super_admin, {})).toBe(false);
  });

  it('refuses a requester who moved, changed role or was deactivated', () => {
    const profile = { role: UserRole.cdc_secretary, isActive: true, gnId: 'g1' };
    const filters = { callerRole: UserRole.cdc_secretary, gnId: 'g2' };
    expect(requesterStillCovers(profile, filters)).toBe(false);
    expect(requesterStillCovers(profile, filters, ['g2'])).toBe(true);
    expect(requesterStillCovers({ ...profile, isActive: false }, { ...filters, gnId: 'g1' })).toBe(false);
    expect(requesterStillCovers({ ...profile, role: UserRole.team_member }, filters)).toBe(false);
  });

  it('escapes Excel header codes in names', () => {
    const stamp = buildStamp({ id: 'e1' }, { fullName: 'A & B' }, { fullName: 'C' });
    expect(watermarkHeaderFooter(stamp).oddHeader).toContain('A && B');
  });
});
