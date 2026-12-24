import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '../common/scope/scope.types';
import { assertClientChannelAllowed } from './client-channel.policy';

describe('assertClientChannelAllowed', () => {
  const codeOf = (fn: () => void): string | undefined => {
    try {
      fn();
    } catch (e) {
      return ((e as ForbiddenException).getResponse() as { code?: string })
        .code;
    }
    return undefined;
  };

  it('blocks team members from the web dashboard (header or body)', () => {
    expect(
      codeOf(() => assertClientChannelAllowed(UserRole.team_member, 'web')),
    ).toBe('WEB_ACCESS_RESTRICTED');
    expect(
      codeOf(() =>
        assertClientChannelAllowed(UserRole.team_member, undefined, 'web'),
      ),
    ).toBe('WEB_ACCESS_RESTRICTED');
  });

  it('allows team members on mobile', () => {
    expect(
      codeOf(() => assertClientChannelAllowed(UserRole.team_member, 'mobile')),
    ).toBeUndefined();
  });

  it('blocks web-only admin roles from mobile, except sda and dc (data entry)', () => {
    expect(
      codeOf(() => assertClientChannelAllowed(UserRole.admin, 'mobile')),
    ).toBe('MOBILE_ACCESS_RESTRICTED');
    expect(
      codeOf(() =>
        assertClientChannelAllowed(UserRole.super_admin, undefined, 'mobile'),
      ),
    ).toBe('MOBILE_ACCESS_RESTRICTED');
    expect(
      codeOf(() => assertClientChannelAllowed(UserRole.sda, 'mobile')),
    ).toBeUndefined();
    expect(
      codeOf(() => assertClientChannelAllowed(UserRole.dc, 'mobile')),
    ).toBeUndefined();
  });

  it('does not restrict when the client type is unknown', () => {
    expect(
      codeOf(() => assertClientChannelAllowed(UserRole.team_member)),
    ).toBeUndefined();
    expect(
      codeOf(() => assertClientChannelAllowed(UserRole.admin)),
    ).toBeUndefined();
  });
});
