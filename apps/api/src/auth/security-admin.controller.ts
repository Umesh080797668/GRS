import { Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { CurrentUser } from './current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { SessionsService } from './sessions.service';
import { MfaService } from './mfa/mfa.service';
import { SecurityEventsService } from '../common/security/security-events.service';

/** Administrative account-security actions (lost phone, suspected compromise). */
@ApiTags('security-admin')
@ApiBearerAuth()
@Controller('v1/security-admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SecurityAdminController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly mfa: MfaService,
    private readonly events: SecurityEventsService,
  ) { }

  @Post('accounts/:id/revoke-sessions')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.super_admin, UserRole.admin)
  @ApiOperation({ summary: 'Sign an account out of every device' })
  async revokeSessions(@CurrentUser() actor: ScopeContext, @Param('id', new ParseUUIDPipe()) id: string) {
    const revoked = await this.sessions.revokeOthers(id);
    await this.events.record({ type: 'session_revoked', profileId: id, meta: { by: 'admin', actor: actor.userId, revoked } });
    return { revoked };
  }

  @Post('accounts/:id/reset-mfa')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.super_admin)
  @ApiOperation({ summary: 'Remove an account\'s second factor (the user must enrol again)' })
  async resetMfa(@CurrentUser() actor: ScopeContext, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.mfa.resetForUser(id);
    await this.sessions.revokeOthers(id);
    await this.events.record({ type: 'mfa_reset', profileId: id, meta: { actor: actor.userId } });
    return { success: true };
  }
}
