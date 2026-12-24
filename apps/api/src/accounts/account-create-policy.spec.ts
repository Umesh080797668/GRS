import { UserRole, type ScopeContext } from '../common/scope/scope.types';
import {
  assertCreatorHasAreaScope,
  assertCreatorMayCreateRole,
  assertTargetAreaComplete,
  assertTargetWithinCreatorScope,
  effectiveTeamIdFor,
  inheritCreatorTerritory,
  resolveDistrictTerritory,
  resolveDsTerritory,
  resolveGnTerritory,
  resolveTeamTerritory,
} from './account-create-policy';

const who = (over: Partial<ScopeContext>): ScopeContext => ({
  userId: 'u',
  role: UserRole.super_admin,
  ...over,
});

/** Returns the `code` of the HttpException thrown by fn, or undefined when nothing is thrown. */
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

describe('account-create-policy', () => {
  describe('assertCreatorMayCreateRole', () => {
    it('follows the role matrix', () => {
      expect(
        codeOf(() =>
          assertCreatorMayCreateRole(
            who({ role: UserRole.team_member }),
            UserRole.team_member,
          ),
        ),
      ).toBe('CANNOT_CREATE_ROLE');
      expect(
        codeOf(() =>
          assertCreatorMayCreateRole(
            who({ role: UserRole.super_admin }),
            UserRole.admin,
          ),
        ),
      ).toBeUndefined();
      expect(
        codeOf(() =>
          assertCreatorMayCreateRole(
            who({ role: UserRole.cdc_secretary }),
            UserRole.admin,
          ),
        ),
      ).toBe('CANNOT_CREATE_ROLE');
    });
  });

  describe('assertCreatorHasAreaScope (fail closed)', () => {
    it.each([
      [UserRole.cdc_secretary, {}, 'OUT_OF_SCOPE_TEAM'],
      [UserRole.sda, { dsId: 'ds1' }, 'OUT_OF_SCOPE_DS'],
      [UserRole.sda, { districtId: 'd1' }, 'OUT_OF_SCOPE_DS'],
      [UserRole.dc, {}, 'OUT_OF_SCOPE_DISTRICT'],
    ])('%s with %j -> %s', (role, extra, code) => {
      expect(
        codeOf(() => assertCreatorHasAreaScope(who({ role, ...extra }))),
      ).toBe(code);
    });
    it('passes when scoped, and for national roles', () => {
      expect(
        codeOf(() =>
          assertCreatorHasAreaScope(
            who({ role: UserRole.cdc_secretary, teamId: 't1' }),
          ),
        ),
      ).toBeUndefined();
      expect(
        codeOf(() => assertCreatorHasAreaScope(who({ role: UserRole.admin }))),
      ).toBeUndefined();
    });
  });

  describe('effectiveTeamIdFor', () => {
    it('defaults team members to the creator team, others to nothing', () => {
      const sec = who({ role: UserRole.cdc_secretary, teamId: 't1' });
      expect(effectiveTeamIdFor(sec, UserRole.team_member)).toBe('t1');
      expect(effectiveTeamIdFor(sec, UserRole.team_member, 't9')).toBe('t9');
      expect(effectiveTeamIdFor(sec, UserRole.cdc_secretary)).toBeUndefined();
    });
  });

  describe('assertTargetWithinCreatorScope', () => {
    it('cdc_secretary may only target own team / GN / DS / district', () => {
      const sec = who({
        role: UserRole.cdc_secretary,
        teamId: 't1',
        gnId: 'gn1',
        dsId: 'ds1',
        districtId: 'd1',
      });
      expect(codeOf(() => assertTargetWithinCreatorScope(sec, {}, 't2'))).toBe(
        'OUT_OF_SCOPE_TEAM',
      );
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(sec, { gnId: 'gn2' }, 't1'),
        ),
      ).toBe('OUT_OF_SCOPE_GN');
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(sec, { dsId: 'ds2' }, 't1'),
        ),
      ).toBe('OUT_OF_SCOPE_DS');
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(sec, { districtId: 'd2' }, 't1'),
        ),
      ).toBe('OUT_OF_SCOPE_DISTRICT');
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(
            sec,
            { gnId: 'gn1', dsId: 'ds1', districtId: 'd1' },
            't1',
          ),
        ),
      ).toBeUndefined();
    });
    it('dc and sda are limited to their district / DS', () => {
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(
            who({ role: UserRole.dc, districtId: 'd1' }),
            { districtId: 'd2' },
            undefined,
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DISTRICT');
      const sda = who({ role: UserRole.sda, districtId: 'd1', dsId: 'ds1' });
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(sda, { districtId: 'd2' }, undefined),
        ),
      ).toBe('OUT_OF_SCOPE_DISTRICT');
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(sda, { dsId: 'ds2' }, undefined),
        ),
      ).toBe('OUT_OF_SCOPE_DS');
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(sda, { dsId: 'ds1' }, undefined),
        ),
      ).toBeUndefined();
    });
    it('national roles are unrestricted', () => {
      expect(
        codeOf(() =>
          assertTargetWithinCreatorScope(
            who({ role: UserRole.admin }),
            { districtId: 'x', dsId: 'y', gnId: 'z' },
            't',
          ),
        ),
      ).toBeUndefined();
    });
  });

  describe('assertTargetAreaComplete', () => {
    it('requires a team for secretaries and members unless the creator is super_admin/admin', () => {
      const dc = who({ role: UserRole.dc, districtId: 'd1' });
      expect(
        codeOf(() =>
          assertTargetAreaComplete(dc, UserRole.cdc_secretary, {}, undefined),
        ),
      ).toBe('TEAM_REQUIRED');
      expect(
        codeOf(() =>
          assertTargetAreaComplete(dc, UserRole.team_member, {}, undefined),
        ),
      ).toBe('TEAM_REQUIRED');
      expect(
        codeOf(() =>
          assertTargetAreaComplete(
            who({ role: UserRole.admin }),
            UserRole.team_member,
            {},
            undefined,
          ),
        ),
      ).toBeUndefined();
      expect(
        codeOf(() =>
          assertTargetAreaComplete(dc, UserRole.team_member, {}, 't1'),
        ),
      ).toBeUndefined();
    });
    it('requires DS+district for sda and district for dc (falling back to the creator)', () => {
      const cg = who({ role: UserRole.cg });
      expect(
        codeOf(() =>
          assertTargetAreaComplete(
            cg,
            UserRole.sda,
            { dsId: 'ds1' },
            undefined,
          ),
        ),
      ).toBe('DS_REQUIRED');
      expect(
        codeOf(() =>
          assertTargetAreaComplete(
            cg,
            UserRole.sda,
            { dsId: 'ds1', districtId: 'd1' },
            undefined,
          ),
        ),
      ).toBeUndefined();
      expect(
        codeOf(() => assertTargetAreaComplete(cg, UserRole.dc, {}, undefined)),
      ).toBe('DISTRICT_REQUIRED');
      expect(
        codeOf(() =>
          assertTargetAreaComplete(
            who({ role: UserRole.dc, districtId: 'd1' }),
            UserRole.dc,
            {},
            undefined,
          ),
        ),
      ).toBeUndefined();
    });
  });

  describe('resolveTeamTerritory', () => {
    it('derives the territory from the team', () => {
      expect(resolveTeamTerritory(who({}), {}, team, 't1')).toEqual({
        districtId: 'd1',
        dsId: 'ds1',
        gnId: 'gn1',
        teamId: 't1',
      });
    });
    it('rejects creators outside the team territory', () => {
      expect(
        codeOf(() =>
          resolveTeamTerritory(
            who({ role: UserRole.dc, districtId: 'dX' }),
            {},
            team,
            't1',
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DISTRICT');
      expect(
        codeOf(() =>
          resolveTeamTerritory(
            who({ role: UserRole.sda, districtId: 'd1', dsId: 'dsX' }),
            {},
            team,
            't1',
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DS');
      expect(
        codeOf(() =>
          resolveTeamTerritory(
            who({ role: UserRole.cdc_secretary, teamId: 't9' }),
            {},
            team,
            't1',
          ),
        ),
      ).toBe('OUT_OF_SCOPE_TEAM');
    });
    it('rejects mismatching explicit targets', () => {
      expect(
        codeOf(() =>
          resolveTeamTerritory(who({}), { districtId: 'x' }, team, 't1'),
        ),
      ).toBe('TERRITORY_MISMATCH');
      expect(
        codeOf(() => resolveTeamTerritory(who({}), { dsId: 'x' }, team, 't1')),
      ).toBe('TERRITORY_MISMATCH');
      expect(
        codeOf(() => resolveTeamTerritory(who({}), { gnId: 'x' }, team, 't1')),
      ).toBe('TERRITORY_MISMATCH');
    });
  });

  describe('resolveGnTerritory', () => {
    const gn = { dsId: 'ds1', ds: { districtId: 'd1' } };
    it('derives and validates', () => {
      expect(resolveGnTerritory(who({}), { gnId: 'gn1' }, gn)).toEqual({
        districtId: 'd1',
        dsId: 'ds1',
        gnId: 'gn1',
        teamId: undefined,
      });
      expect(
        codeOf(() =>
          resolveGnTerritory(
            who({ role: UserRole.dc, districtId: 'dX' }),
            { gnId: 'gn1' },
            gn,
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DISTRICT');
      expect(
        codeOf(() =>
          resolveGnTerritory(
            who({ role: UserRole.sda, districtId: 'd1', dsId: 'dsX' }),
            { gnId: 'gn1' },
            gn,
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DS');
      expect(
        codeOf(() =>
          resolveGnTerritory(who({}), { gnId: 'gn1', dsId: 'x' }, gn),
        ),
      ).toBe('TERRITORY_MISMATCH');
    });
  });

  describe('resolveDsTerritory', () => {
    const ds = { id: 'ds1', districtId: 'd1' };
    it('derives and validates', () => {
      expect(resolveDsTerritory(who({}), { dsId: 'ds1' }, ds)).toEqual({
        districtId: 'd1',
        dsId: 'ds1',
        gnId: undefined,
        teamId: undefined,
      });
      expect(
        codeOf(() =>
          resolveDsTerritory(
            who({ role: UserRole.dc, districtId: 'dX' }),
            { dsId: 'ds1' },
            ds,
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DISTRICT');
      expect(
        codeOf(() =>
          resolveDsTerritory(
            who({ role: UserRole.sda, districtId: 'd1', dsId: 'dsX' }),
            { dsId: 'ds1' },
            ds,
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DS');
      expect(
        codeOf(() =>
          resolveDsTerritory(who({}), { dsId: 'ds1', districtId: 'x' }, ds),
        ),
      ).toBe('TERRITORY_MISMATCH');
    });
  });

  describe('resolveDistrictTerritory / inheritCreatorTerritory', () => {
    it('limits dc and sda to their own district', () => {
      expect(
        codeOf(() =>
          resolveDistrictTerritory(
            who({ role: UserRole.dc, districtId: 'd1' }),
            'd2',
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DISTRICT');
      expect(
        codeOf(() =>
          resolveDistrictTerritory(
            who({ role: UserRole.sda, districtId: 'd1' }),
            'd2',
          ),
        ),
      ).toBe('OUT_OF_SCOPE_DISTRICT');
      expect(
        resolveDistrictTerritory(who({ dsId: 'ds1', gnId: 'gn1' }), 'd2'),
      ).toEqual({
        districtId: 'd2',
        dsId: 'ds1',
        gnId: 'gn1',
        teamId: undefined,
      });
    });
    it('inherits the creator territory when nothing is requested', () => {
      expect(
        inheritCreatorTerritory(
          who({ districtId: 'd1', dsId: 'ds1', gnId: 'gn1' }),
          't1',
        ),
      ).toEqual({ districtId: 'd1', dsId: 'ds1', gnId: 'gn1', teamId: 't1' });
      expect(inheritCreatorTerritory(who({}), undefined)).toEqual({
        districtId: undefined,
        dsId: undefined,
        gnId: undefined,
        teamId: undefined,
      });
    });
  });
});
