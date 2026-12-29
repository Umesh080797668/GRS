import {
  Body,
  Controller,
  DefaultValuePipe,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { CurrentUser } from './current-user.decorator';
import { UserRole, getRoleRank } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from './sessions.service';
import { MfaService } from './mfa/mfa.service';
import { SecurityEventsService } from '../common/security/security-events.service';
import { DeviceCommandsService } from './device-commands.service';
import { DeviceDiagnosticsService } from './device-diagnostics.service';
import { IssueDeviceCommandDto } from './dto/device-command.dto';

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
    private readonly deviceCommands: DeviceCommandsService,
    private readonly diagnostics: DeviceDiagnosticsService,
    private readonly prisma: PrismaService,
  ) { }

  private async assertCanManageTargetRank(
    actor: ScopeContext,
    targetId: string,
  ): Promise<void> {
    if (actor.role === UserRole.super_admin) return;
    const target = await this.prisma.profile.findUnique({
      where: { id: targetId },
      select: { role: true },
    });
    if (!target) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Account not found',
      });
    }
    if (getRoleRank(actor.role) <= getRoleRank(target.role)) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_RANK',
        message:
          'Cannot perform security actions on an account of equal or higher rank',
      });
    }
  }

  @Post('accounts/:id/revoke-sessions')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.super_admin, UserRole.admin)
  @ApiOperation({ summary: 'Sign an account out of every device' })
  async revokeSessions(
    @CurrentUser() actor: ScopeContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.assertCanManageTargetRank(actor, id);
    const revoked = await this.sessions.revokeOthers(id);
    await this.events.record({
      type: 'session_revoked',
      profileId: id,
      meta: { by: 'admin', actor: actor.userId, revoked },
    });
    return { revoked };
  }

  @Post('accounts/:id/reset-mfa')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.super_admin)
  @ApiOperation({
    summary: "Remove an account's second factor (the user must enrol again)",
  })
  async resetMfa(
    @CurrentUser() actor: ScopeContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.mfa.resetForUser(id);
    await this.sessions.revokeOthers(id);
    await this.events.record({
      type: 'mfa_reset',
      profileId: id,
      meta: { actor: actor.userId },
    });
    return { success: true };
  }

  @Post('accounts/:id/device-commands')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.super_admin, UserRole.admin)
  @ApiOperation({
    summary: 'Queue a remote lock or wipe for a lost or compromised device',
  })
  async issueDeviceCommand(
    @CurrentUser() actor: ScopeContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: IssueDeviceCommandDto,
  ) {
    await this.assertCanManageTargetRank(actor, id);
    return this.deviceCommands.issue(actor, id, {
      command: dto.command,
      deviceId: dto.device_id,
      reason: dto.reason,
      revokeSessions: dto.revoke_sessions,
    });
  }

  @Get('accounts/:id/device-commands')
  @Roles(UserRole.super_admin, UserRole.admin)
  @ApiOperation({ summary: 'Remote lock/wipe history for an account' })
  async listDeviceCommands(@Param('id', new ParseUUIDPipe()) id: string) {
    return { commands: await this.deviceCommands.listForAccount(id) };
  }

  @Get('accounts/:id/devices')
  @Roles(UserRole.super_admin, UserRole.admin)
  @ApiOperation({
    summary: 'Phones an account has signed in from (to target a lock/wipe)',
  })
  async listAccountDevices(@Param('id', new ParseUUIDPipe()) id: string) {
    return { devices: await this.deviceCommands.devicesForAccount(id) };
  }

  @Get('device-events')
  @Roles(UserRole.super_admin, UserRole.admin)
  @ApiOperation({ summary: 'Recent lock/wipe and root/tamper events' })
  async deviceEvents(
    @Query('limit', new DefaultValuePipe(100), ParseIntPipe) limit: number,
  ) {
    return { events: await this.deviceCommands.recentDeviceEvents(limit) };
  }

  @Get('diagnostics')
  @Roles(UserRole.super_admin, UserRole.admin)
  @ApiOperation({
    summary: 'Recent scrubbed crash / ANR reports uploaded by the mobile app',
  })
  async listDiagnostics(
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
    @Query('category') category?: string,
  ) {
    return {
      diagnostics: await this.diagnostics.listRecent({
        limit,
        category: category?.slice(0, 48),
      }),
    };
  }
}
