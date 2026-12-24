/**
 * UX / channel guard enforcing web-only vs mobile-only role boundaries.
 * Authoritative API access control is still enforced via `@Roles(...)` and `ScopeService`.
 * Extracted from auth.service.ts.
 */
import { ForbiddenException } from '@nestjs/common';
import { isWebOnlyRole, UserRole } from '../common/scope/scope.types';

export function assertClientChannelAllowed(
  role: UserRole,
  clientType?: string,
  dtoClientType?: string,
): void {
  const isWeb = clientType === 'web' || dtoClientType === 'web';
  const isMobile = clientType === 'mobile' || dtoClientType === 'mobile';

  if (isWeb && role === UserRole.team_member) {
    throw new ForbiddenException({
      code: 'WEB_ACCESS_RESTRICTED',
      message:
        'Team members (Level 5) are restricted to the mobile application and cannot access the web dashboard.',
    });
  }

  // SDA and DC may use the mobile app (data-entry forms only).
  const mobileDataEntryRole = role === UserRole.sda || role === UserRole.dc;
  if (isMobile && isWebOnlyRole(role) && !mobileDataEntryRole) {
    throw new ForbiddenException({
      code: 'MOBILE_ACCESS_RESTRICTED',
      message_key: 'errors.auth.mobile_restricted',
      message:
        'This administrative role is restricted to the web dashboard and does not have mobile app access.',
    });
  }
}
