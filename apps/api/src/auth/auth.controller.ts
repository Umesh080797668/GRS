import {
  Optional,
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Req,
  Res,
  Param,
  Delete,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { AddEmailDto } from './dto/add-email.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { LogoutDto } from './dto/logout.dto';
import { SwitchAreaDto } from './dto/switch-area.dto';
import { HeartbeatDto } from './dto/heartbeat.dto';
import { DeviceHealthService } from './device-health.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { CurrentUser } from './current-user.decorator';
import { normalizeClientType } from './session-activity.service';
import type { ScopeContext } from '../common/scope/scope.types';
import * as crypto from 'crypto';
import { SessionsService } from './sessions.service';
import { bindSessionToDevice } from './device-binding';
import {
  assertCookieRequestOrigin,
  clearRefreshCookie,
  deliverSession,
  readCookie,
  refreshCookieName,
} from './refresh-cookie';
import type { Request, Response } from 'express';

@ApiTags('auth')
@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessionsService?: SessionsService,
    @Optional() private readonly deviceHealth?: DeviceHealthService,
  ) { }

  private userAgentOf(req?: Request): string | undefined {
    const ua = req?.headers?.['user-agent'];
    return typeof ua === 'string' ? ua : undefined;
  }

  private ctxOf(req?: Request) {
    return {
      ip: req?.ip || req?.socket?.remoteAddress,
      userAgent: this.userAgentOf(req),
    };
  }

  private extractClientMeta(req?: Request, explicitDeviceId?: string) {
    const headers = req?.headers ?? {};
    const headerDeviceId =
      typeof headers['x-device-id'] === 'string'
        ? headers['x-device-id']
        : undefined;
    const deviceId = explicitDeviceId || headerDeviceId;
    const clientType = normalizeClientType({
      clientType:
        typeof headers['x-client-type'] === 'string'
          ? headers['x-client-type']
          : undefined,
      deviceId,
      hasAppVersionHeader: Boolean(headers['x-app-version']),
      userAgent:
        typeof headers['user-agent'] === 'string'
          ? headers['user-agent']
          : undefined,
    });
    return { clientType, deviceId };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in with generated GRS ID or verified email and password',
  })
  @ApiResponse({
    status: 200,
    description: 'Authentication successful or password change required',
  })
  @ApiResponse({
    status: 401,
    description: 'Invalid credentials or account locked',
  })
  async login(
    @Body() dto: LoginDto,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const clientIp = req?.ip || req?.socket?.remoteAddress || '127.0.0.1';
    const { clientType, deviceId } = this.extractClientMeta(req, dto.deviceId);
    if (!dto.deviceId && deviceId) {
      dto.deviceId = deviceId;
    }
    const result = await this.authService.login(
      dto,
      clientIp,
      clientType,
      this.userAgentOf(req),
    );
    await bindSessionToDevice(this.sessionsService, req, res, clientType, result);
    return deliverSession(result, clientType, res);
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Change password on first sign-in or user profile update',
  })
  async changePassword(
    @CurrentUser() user: ScopeContext,
    @Body() dto: ChangePasswordDto,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const { clientType, deviceId } = this.extractClientMeta(req);
    const result = await this.authService.changePassword(
      user.userId,
      dto,
      clientType,
      deviceId,
      this.ctxOf(req),
    );
    await bindSessionToDevice(this.sessionsService, req, res, clientType, result);
    return deliverSession(result, clientType, res);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token and issue new session pair' })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const { clientType } = this.extractClientMeta(req);
    let body = dto;
    // Web: the token comes from the HttpOnly cookie, never from script-readable storage.
    if (clientType === 'web' && !dto?.refreshToken) {
      assertCookieRequestOrigin(req);
      body = { ...dto, refreshToken: readCookie(req, refreshCookieName()) };
    }
    try {
      const session = await this.authService.refreshTokens(
        body,
        clientType,
        this.ctxOf(req),
      );
      return deliverSession(session, clientType, res);
    } catch (err) {
      // A rejected cookie is useless: drop it so the browser stops sending it.
      if (clientType === 'web' && res) clearRefreshCookie(res);
      throw err;
    }
  }

  @Post('web/signout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Web sign-out that works with an expired access token: revokes the cookie session and clears the cookie',
  })
  async webSignOut(@Req() req?: Request, @Res({ passthrough: true }) res?: Response) {
    assertCookieRequestOrigin(req);
    const raw = readCookie(req, refreshCookieName());
    let revoked = false;
    if (raw && this.sessionsService) {
      const hash = crypto.createHash('sha256').update(raw).digest('hex');
      const family = await this.sessionsService.familyOfToken(hash);
      if (family) {
        const owner = await this.authService.profileIdOfRefreshHash(hash);
        if (owner) revoked = await this.sessionsService.revoke(owner, family).then(() => true, () => false);
      }
    }
    if (res) clearRefreshCookie(res);
    // False tells the web app that nothing was ended, so it falls back to /logout.
    return { success: true, revoked };
  }

  /**
   * Family of the caller's own refresh token. The web app sends it as a cookie;
   * the mobile app has no cookie jar and presents it in X-Refresh-Token.
   */
  private async currentFamily(req?: Request): Promise<string | undefined> {
    if (!this.sessionsService) return undefined;
    const header = req?.headers?.['x-refresh-token'];
    const raw = readCookie(req, refreshCookieName()) || (typeof header === 'string' ? header : undefined);
    if (!raw) return undefined;
    return this.sessionsService.familyOfToken(crypto.createHash('sha256').update(raw).digest('hex'));
  }

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List signed-in devices with device details (refresh-token families)' })
  async listSessions(@CurrentUser() user: ScopeContext, @Req() req?: Request) {
    const current = await this.currentFamily(req);
    const devices = await this.sessionsService!.list(user.userId, current);
    // `sessions` kept for older clients; `devices` is the same list.
    return { sessions: devices, devices };
  }

  @Delete('sessions/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign out one device' })
  async revokeSession(@CurrentUser() user: ScopeContext, @Param('id') id: string) {
    await this.sessionsService!.revoke(user.userId, id);
    return { success: true };
  }

  @Post('sessions/revoke-others')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign out every device except this one' })
  async revokeOtherSessions(@CurrentUser() user: ScopeContext, @Req() req?: Request) {
    const keep = await this.currentFamily(req);
    return { revoked: await this.sessionsService!.revokeOthers(user.userId, keep) };
  }

  @Post('switch-area')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Switch active GN area session for multi-GN CDC secretary (Decision C20)',
  })
  async switchArea(
    @CurrentUser() user: ScopeContext,
    @Body() dto: SwitchAreaDto,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const { clientType, deviceId } = this.extractClientMeta(req, dto.deviceId);
    if (!dto.deviceId && deviceId) {
      dto.deviceId = deviceId;
    }
    const session = await this.authService.switchArea(user.userId, dto, clientType);
    await bindSessionToDevice(this.sessionsService, req, res, clientType, session);
    return deliverSession(session, clientType, res);
  }

  @Get('assignments')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List assigned GN divisions for current user' })
  async getAssignments(@CurrentUser() user: ScopeContext) {
    return this.authService.getAssignments(user.userId);
  }

  @Post('heartbeat')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Keep active user session alive and update lastActiveAt',
  })
  async heartbeat(
    @CurrentUser() user: ScopeContext,
    @Body() dto?: HeartbeatDto,
    @Req() req?: Request,
  ) {
    const { clientType, deviceId } = this.extractClientMeta(req, dto?.deviceId);
    const result = await this.authService.recordHeartbeat(user.userId, clientType, deviceId);
    if (clientType === 'mobile') {
      const header = (name: string) => {
        const value = req?.headers?.[name];
        return typeof value === 'string' ? value : undefined;
      };
      await this.deviceHealth?.record(user.userId, dto ?? {}, {
        installId: header('x-install-id'),
        appVersion: header('x-app-version'),
      });
    }
    return result;
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign out and revoke active refresh tokens' })
  async logout(
    @CurrentUser() user: ScopeContext,
    @Body() dto?: LogoutDto,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const { clientType, deviceId } = this.extractClientMeta(req, dto?.deviceId);
    const result = await this.authService.logout(user.userId, deviceId, clientType);
    if (clientType === 'web' && res) clearRefreshCookie(res);
    return result;
  }

  @Post('email/add')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Add pending email and dispatch 6-digit OTP code' })
  async addEmail(@CurrentUser() user: ScopeContext, @Body() dto: AddEmailDto) {
    return this.authService.addPendingEmail(
      user.userId,
      dto.email,
      dto.currentPassword,
    );
  }

  @Post('email/verify')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verify 6-digit OTP code and promote pending email',
  })
  async verifyEmail(
    @CurrentUser() user: ScopeContext,
    @Body() dto: VerifyEmailDto,
  ) {
    return this.authService.verifyEmail(user.userId, dto.code);
  }

  @Post('forgot')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Request password reset code via email (uniform 200)',
  })
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req?: Request) {
    const clientIp = req?.ip || req?.socket?.remoteAddress || '127.0.0.1';
    return this.authService.forgotPassword(dto.email, clientIp);
  }

  @Post('reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset password using verified 6-digit email code' })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req?: Request) {
    const clientIp = req?.ip || req?.socket?.remoteAddress || '127.0.0.1';
    return this.authService.resetPassword(dto.email, dto.code, dto.newPassword, clientIp);
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update user profile settings (preferredLanguage)' })
  async updateProfile(
    @CurrentUser() user: ScopeContext,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.authService.updateProfile(user.userId, dto);
  }
}
