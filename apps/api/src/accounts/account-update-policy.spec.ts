import { UserRole, type ScopeContext } from '../common/scope/scope.types';
import {
  assertMayAssignToTeam,
  buildProfileUpdateData,
  normalizeUpdatePhone,
} from './account-update-policy';

const who = (over: Partial<ScopeContext>): ScopeContext => ({
  userId: 'admin-1',
  role: UserRole.super_admin,
  ...over,
});
const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return ((e as { getResponse: () => { code?: string } }).getResponse() ?? {})
      .code;
  }
  return undefined;
};
const team = {
  id: 't1',
  gnId: 'gn1',
  gn: { dsId: 'ds1', ds: { districtId: 'd1' } },
};

describe('assertMayAssignToTeam', () => {
  it('cdc_secretary: only their own team', () => {
    expect(
      codeOf(() =>
        assertMayAssignToTeam(
          who({ role: UserRole.cdc_secretary, teamId: 't1' }),
          't1',
          team,
        ),
      ),
    ).toBeUndefined();
    expect(
      codeOf(() =>
        assertMayAssignToTeam(
          who({ role: UserRole.cdc_secretary, teamId: 't9' }),
          't1',
          team,
        ),
      ),
    ).toBe('OUT_OF_SCOPE_TEAM');
  });

  it('sda: team must be in their DS division and district', () => {
    const sda = who({ role: UserRole.sda, dsId: 'ds1', districtId: 'd1' });
    expect(
      codeOf(() => assertMayAssignToTeam(sda, 't1', team)),
    ).toBeUndefined();
    expect(
      codeOf(() =>
        assertMayAssignToTeam(
          who({ role: UserRole.sda, dsId: 'dsX', districtId: 'd1' }),
          't1',
          team,
        ),
      ),
    ).toBe('OUT_OF_SCOPE_DS');
    expect(
      codeOf(() =>
        assertMayAssignToTeam(
          who({ role: UserRole.sda, dsId: 'ds1', districtId: 'dX' }),
          't1',
          team,
        ),
      ),
    ).toBe('OUT_OF_SCOPE_DISTRICT');
  });

  it('dc: team must be in their district', () => {
    expect(
      codeOf(() =>
        assertMayAssignToTeam(
          who({ role: UserRole.dc, districtId: 'd1' }),
          't1',
          team,
        ),
      ),
    ).toBeUndefined();
    expect(
      codeOf(() =>
        assertMayAssignToTeam(
          who({ role: UserRole.dc, districtId: 'dX' }),
          't1',
          team,
        ),
      ),
    ).toBe('OUT_OF_SCOPE_DISTRICT');
  });

  it('national roles are unrestricted', () => {
    for (const role of [UserRole.super_admin, UserRole.admin, UserRole.cg]) {
      expect(
        codeOf(() => assertMayAssignToTeam(who({ role }), 't1', team)),
      ).toBeUndefined();
    }
  });
});

describe('normalizeUpdatePhone', () => {
  it('undefined = unchanged, blank = clear, valid = E.164, invalid = 400', () => {
    expect(normalizeUpdatePhone(undefined)).toBeUndefined();
    expect(normalizeUpdatePhone('')).toBeNull();
    expect(normalizeUpdatePhone('   ')).toBeNull();
    expect(normalizeUpdatePhone('0771234567')).toBe('+94771234567');
    expect(codeOf(() => normalizeUpdatePhone('12'))).toBe(
      'INVALID_PHONE_NUMBER',
    );
  });
});

describe('buildProfileUpdateData', () => {
  const now = new Date('2026-12-19T00:00:00Z');
  const none = {};

  it('only sets what was supplied (trimming the name)', () => {
    const d = buildProfileUpdateData(
      { fullName: '  Nimal  ' },
      { teamId: 't1', isActive: true },
      undefined,
      none,
      'a1',
      now,
    );
    expect(d.fullName).toBe('Nimal');
    expect(d.isActive).toBeUndefined();
    expect(d.phoneE164).toBeUndefined();
    expect(d.teamId).toBeUndefined();
    expect(d.deactivatedAt).toBeUndefined();
  });

  it('passes a cleared phone through as null', () => {
    expect(
      buildProfileUpdateData(
        {},
        { teamId: null, isActive: true },
        null,
        none,
        'a1',
        now,
      ).phoneE164,
    ).toBeNull();
  });

  it('moving teams copies the new territory onto the profile', () => {
    const d = buildProfileUpdateData(
      { teamId: 't2' },
      { teamId: 't1', isActive: true },
      undefined,
      { gnId: 'g2', dsId: 's2', districtId: 'd2' },
      'a1',
      now,
    );
    expect(d).toMatchObject({
      teamId: 't2',
      gnId: 'g2',
      dsId: 's2',
      districtId: 'd2',
    });
  });

  it('keeping the same team does not rewrite the territory', () => {
    const d = buildProfileUpdateData(
      { teamId: 't1' },
      { teamId: 't1', isActive: true },
      undefined,
      { gnId: 'g2' },
      'a1',
      now,
    );
    expect(d.gnId).toBeUndefined();
  });

  it('deactivating stamps who/when and invalidates live tokens', () => {
    const d = buildProfileUpdateData(
      { isActive: false },
      { teamId: null, isActive: true },
      undefined,
      none,
      'admin-9',
      now,
    );
    expect(d).toMatchObject({
      isActive: false,
      deactivatedAt: now,
      deactivatedBy: 'admin-9',
      tokenVersion: { increment: 1 },
    });
  });

  it('reactivating clears the deactivation stamps without touching tokens', () => {
    const d = buildProfileUpdateData(
      { isActive: true },
      { teamId: null, isActive: false },
      undefined,
      none,
      'a1',
      now,
    );
    expect(d).toMatchObject({
      isActive: true,
      deactivatedAt: null,
      deactivatedBy: null,
    });
    expect(d.tokenVersion).toBeUndefined();
  });

  it('re-sending the current state changes nothing about deactivation', () => {
    const d = buildProfileUpdateData(
      { isActive: true },
      { teamId: null, isActive: true },
      undefined,
      none,
      'a1',
      now,
    );
    expect(d.deactivatedAt).toBeUndefined();
    expect(d.tokenVersion).toBeUndefined();
  });
});
