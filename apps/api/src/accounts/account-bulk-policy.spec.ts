import { UserRole } from '../common/scope/scope.types';
import {
  assertBulkRequestValid,
  isUserCodeConflict,
  planBulkMembers,
} from './account-bulk-policy';

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return ((e as { getResponse: () => { code?: string } }).getResponse() ?? {})
      .code;
  }
  return undefined;
};

describe('assertBulkRequestValid', () => {
  const ok = { role: UserRole.team_member, count: 10 };

  it('accepts 1..100 accounts', () => {
    expect(
      codeOf(() => assertBulkRequestValid({ ...ok, count: 1 })),
    ).toBeUndefined();
    expect(
      codeOf(() => assertBulkRequestValid({ ...ok, count: 100 })),
    ).toBeUndefined();
  });

  it('rejects counts outside 1..100', () => {
    expect(codeOf(() => assertBulkRequestValid({ ...ok, count: 0 }))).toBe(
      'INVALID_COUNT',
    );
    expect(codeOf(() => assertBulkRequestValid({ ...ok, count: 101 }))).toBe(
      'INVALID_COUNT',
    );
  });

  it('a CDC secretary for a specific team must be exactly one account', () => {
    const sec = { role: UserRole.cdc_secretary, teamId: 't1' };
    expect(codeOf(() => assertBulkRequestValid({ ...sec, count: 2 }))).toBe(
      'INVALID_COUNT',
    );
    expect(
      codeOf(() => assertBulkRequestValid({ ...sec, count: 1 })),
    ).toBeUndefined();
    // without a team the restriction does not apply
    expect(
      codeOf(() =>
        assertBulkRequestValid({ role: UserRole.cdc_secretary, count: 3 }),
      ),
    ).toBeUndefined();
  });

  it('the members list cannot be longer than the count', () => {
    expect(
      codeOf(() =>
        assertBulkRequestValid({ ...ok, count: 2, members: [{}, {}, {}] }),
      ),
    ).toBe('MEMBERS_EXCEED_COUNT');
    expect(
      codeOf(() =>
        assertBulkRequestValid({ ...ok, count: 3, members: [{}, {}] }),
      ),
    ).toBeUndefined();
  });
});

describe('planBulkMembers', () => {
  it('names unnamed members after the role and numbers them from 1', () => {
    expect(
      planBulkMembers(undefined, 3, 'Team Member').map((m) => m.fullName),
    ).toEqual(['Team Member 1', 'Team Member 2', 'Team Member 3']);
  });

  it('uses supplied details, trimming names, normalising phones and defaulting the language to Sinhala', () => {
    const planned = planBulkMembers(
      [
        {
          fullName: '  Nimal  ',
          phoneE164: '0771234567',
          preferredLanguage: 'ta',
        },
        { fullName: ' ' },
      ],
      3,
      'SDA',
    );
    expect(planned[0]).toEqual({
      fullName: 'Nimal',
      phoneE164: '+94771234567',
      preferredLanguage: 'ta',
    });
    expect(planned[1]).toEqual({
      fullName: 'SDA 2',
      phoneE164: undefined,
      preferredLanguage: 'si',
    });
    expect(planned[2]).toEqual({
      fullName: 'SDA 3',
      phoneE164: undefined,
      preferredLanguage: 'si',
    });
  });

  it('a bad phone fails the request and names the member', () => {
    try {
      planBulkMembers([{}, { phoneE164: '12' }], 2, 'X');
      fail('expected a throw');
    } catch (e) {
      const body = (
        e as { getResponse: () => { code: string; message: string } }
      ).getResponse();
      expect(body.code).toBe('INVALID_PHONE_NUMBER');
      expect(body.message).toContain('member 2');
    }
  });
});

describe('isUserCodeConflict', () => {
  it('recognises unique-violation shapes from Prisma and drivers', () => {
    expect(isUserCodeConflict({ code: 'P2002' })).toBe(true);
    expect(
      isUserCodeConflict(
        new Error('Unique constraint failed on the fields: (`user_code`)'),
      ),
    ).toBe(true);
    expect(
      isUserCodeConflict(
        new Error(
          'duplicate key value violates unique constraint "profiles_userCode_key"',
        ),
      ),
    ).toBe(true);
  });

  it('does not treat other failures as a code collision', () => {
    expect(isUserCodeConflict(new Error('connection reset'))).toBe(false);
    expect(isUserCodeConflict({ code: 'P2003' })).toBe(false);
    expect(isUserCodeConflict(undefined)).toBe(false);
  });
});
