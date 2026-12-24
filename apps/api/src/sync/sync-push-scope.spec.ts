import { UserRole, type ScopeContext } from '../common/scope/scope.types';
import {
  clientWriteScopeRejection,
  finishedHouseholdScopeRejection,
} from './sync-push-scope';

const house = { districtId: 'd1', dsId: 'ds1', gnId: 'gn1', teamId: 't1' };
const user = (over: Partial<ScopeContext>): ScopeContext => ({
  userId: 'u1',
  role: UserRole.team_member,
  ...over,
});

describe('clientWriteScopeRejection', () => {
  const gns = new Set(['gn1']);

  it('team_member: own team only', () => {
    expect(
      clientWriteScopeRejection(user({ teamId: 't1' }), house, gns),
    ).toBeNull();
    expect(
      clientWriteScopeRejection(user({ teamId: 't2' }), house, gns)?.code,
    ).toBe('HOUSEHOLD_OUT_OF_SCOPE');
    expect(clientWriteScopeRejection(user({}), house, gns)?.code).toBe(
      'HOUSEHOLD_OUT_OF_SCOPE',
    );
  });

  it('cdc_secretary: any currently assigned GN, nothing else', () => {
    const sec = user({ role: UserRole.cdc_secretary });
    expect(
      clientWriteScopeRejection(sec, house, new Set(['gn1', 'gn9'])),
    ).toBeNull();
    expect(
      clientWriteScopeRejection(sec, house, new Set(['gn9']))?.message,
    ).toContain('assigned GN');
    expect(clientWriteScopeRejection(sec, house, new Set())?.code).toBe(
      'HOUSEHOLD_OUT_OF_SCOPE',
    );
  });

  it('sda: own DS division; missing dsId is rejected', () => {
    expect(
      clientWriteScopeRejection(
        user({ role: UserRole.sda, dsId: 'ds1' }),
        house,
        gns,
      ),
    ).toBeNull();
    expect(
      clientWriteScopeRejection(
        user({ role: UserRole.sda, dsId: 'ds2' }),
        house,
        gns,
      )?.code,
    ).toBe('HOUSEHOLD_OUT_OF_SCOPE');
    expect(
      clientWriteScopeRejection(user({ role: UserRole.sda }), house, gns)?.code,
    ).toBe('HOUSEHOLD_OUT_OF_SCOPE');
  });

  it('dc: own district; missing districtId is rejected', () => {
    expect(
      clientWriteScopeRejection(
        user({ role: UserRole.dc, districtId: 'd1' }),
        house,
        gns,
      ),
    ).toBeNull();
    expect(
      clientWriteScopeRejection(
        user({ role: UserRole.dc, districtId: 'd2' }),
        house,
        gns,
      )?.code,
    ).toBe('HOUSEHOLD_OUT_OF_SCOPE');
    expect(
      clientWriteScopeRejection(user({ role: UserRole.dc }), house, gns)?.code,
    ).toBe('HOUSEHOLD_OUT_OF_SCOPE');
  });

  it.each([UserRole.super_admin, UserRole.admin, UserRole.cg])(
    '%s has national scope',
    (role) => {
      expect(
        clientWriteScopeRejection(user({ role }), house, new Set()),
      ).toBeNull();
    },
  );

  it('unknown roles are unauthorised', () => {
    const r = clientWriteScopeRejection(
      user({ role: 'visitor' as UserRole }),
      house,
      gns,
    );
    expect(r?.code).toBe('ROLE_UNAUTHORIZED');
  });
});

describe('finishedHouseholdScopeRejection', () => {
  it('uses the finish-specific codes', () => {
    expect(
      finishedHouseholdScopeRejection(user({ teamId: 't2' }), house, new Set())
        ?.code,
    ).toBe('OUT_OF_SCOPE_TEAM');
    expect(
      finishedHouseholdScopeRejection(
        user({ role: UserRole.cdc_secretary }),
        house,
        new Set(),
      )?.code,
    ).toBe('OUT_OF_SCOPE_GN');
    expect(
      finishedHouseholdScopeRejection(
        user({ role: UserRole.sda, dsId: 'x' }),
        house,
        new Set(),
      )?.code,
    ).toBe('OUT_OF_SCOPE_DS');
    expect(
      finishedHouseholdScopeRejection(
        user({ role: UserRole.dc, districtId: 'x' }),
        house,
        new Set(),
      )?.code,
    ).toBe('OUT_OF_SCOPE_DISTRICT');
  });

  it('allows the owning scope', () => {
    expect(
      finishedHouseholdScopeRejection(user({ teamId: 't1' }), house, new Set()),
    ).toBeNull();
    expect(
      finishedHouseholdScopeRejection(
        user({ role: UserRole.cdc_secretary }),
        house,
        new Set(['gn1']),
      ),
    ).toBeNull();
  });

  it('documents preserved behaviour: sda/dc without a scope id are NOT rejected when finishing', () => {
    expect(
      finishedHouseholdScopeRejection(
        user({ role: UserRole.sda }),
        house,
        new Set(),
      ),
    ).toBeNull();
    expect(
      finishedHouseholdScopeRejection(
        user({ role: UserRole.dc }),
        house,
        new Set(),
      ),
    ).toBeNull();
  });
});
