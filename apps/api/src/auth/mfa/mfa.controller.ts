import { Body, Controller, Get, HttpCode, HttpStatus, Optional, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthService } from '../auth.service';
import { JwtAuthGuard } from '../jwt-auth.guard';
import { CurrentUser } from '../current-user.decorator';
import { normalizeClientType } from '../session-activity.service';
import { deliverSession } from '../refresh-cookie';
import { SessionsService } from '../sessions.service';
import { bindSessionToDevice } from '../device-binding';
import type { ScopeContext } from '../../common/scope/scope.types';
import { MfaService } from './mfa.service';
import { MfaCodeDto, MfaSetupConfirmDto, MfaSetupStartDto, MfaVerifyDto } from './mfa.dto';
import { PrismaService } from '../../prisma/prisma.service';
import type { Request, Response } from 'express';

function meta(req: Request) {
  const headers = req?.headers ?? {};
  const deviceId = typeof headers['x-device-id'] === 'string' ? headers['x-device-id'] : undefined;
  const userAgent = typeof headers['user-agent'] === 'string' ? headers['user-agent'] : undefined;
  const clientType = normalizeClientType({
    clientType: typeof headers['x-client-type'] === 'string' ? headers['x-client-type'] : undefined,
    deviceId,
    hasAppVersionHeader: Boolean(headers['x-app-version']),
    userAgent,
  });
  return { clientType, deviceId, userAgent, ip: req?.ip || req?.socket?.remoteAddress };
}

@ApiTags('auth')
@Controller('v1/auth/mfa')
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
    @Optional() private readonly sessions?: SessionsService,
  ) { }

  // ---- login completion (uses the short-lived mfaToken, no bearer token) ----

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete sign-in with a TOTP or recovery code' })
  async verify(@Body() dto: MfaVerifyDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const m = meta(req);
    const subject = await this.mfa.resolveToken(dto.mfaToken);
    await this.mfa.verifyLogin(subject.id, { code: dto.code, recoveryCode: dto.recoveryCode }, m);
    const session = await this.auth.issueSessionAfterMfa(subject.id, {
      ...m,
      deviceId: dto.deviceId || m.deviceId,
    });
    await bindSessionToDevice(this.sessions, req, res, m.clientType, session);
    return deliverSession(session, m.clientType, res);
  }

  @Post('setup/start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Begin mandatory enrolment (mfaToken from /login)' })
  async setupStart(@Body() dto: MfaSetupStartDto) {
    const subject = await this.mfa.resolveToken(dto.mfaToken);
    return this.mfa.startEnrollment(subject.id, subject.userCode);
  }

  @Post('setup/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirm enrolment, receive recovery codes and the session' })
  async setupConfirm(@Body() dto: MfaSetupConfirmDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const m = meta(req);
    const subject = await this.mfa.resolveToken(dto.mfaToken);
    const { recoveryCodes } = await this.mfa.confirmEnrollment(subject.id, dto.code, m);
    const session = await this.auth.issueSessionAfterMfa(subject.id, {
      ...m,
      deviceId: dto.deviceId || m.deviceId,
    });
    await bindSessionToDevice(this.sessions, req, res, m.clientType, session);
    return { ...deliverSession(session, m.clientType, res), recoveryCodes };
  }

  // ---- self-service for signed-in users ----

  @Get('status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'MFA enrolment status of the current user' })
  async status(@CurrentUser() user: ScopeContext) {
    return this.mfa.status(user.userId);
  }

  @Post('enroll/start')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Voluntary enrolment: get a secret and otpauth URI' })
  async enrollStart(@CurrentUser() user: ScopeContext) {
    const profile = await this.prisma.profile.findUnique({
      where: { id: user.userId },
      select: { userCode: true },
    });
    return this.mfa.startEnrollment(user.userId, profile?.userCode ?? user.userId);
  }

  @Post('enroll/confirm')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirm voluntary enrolment, receive recovery codes' })
  async enrollConfirm(@CurrentUser() user: ScopeContext, @Body() dto: MfaCodeDto, @Req() req: Request) {
    return this.mfa.confirmEnrollment(user.userId, dto.code, meta(req));
  }

  @Post('recovery-codes')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Replace recovery codes (needs a current TOTP code)' })
  async regenerate(@CurrentUser() user: ScopeContext, @Body() dto: MfaCodeDto, @Req() req: Request) {
    return this.mfa.regenerateRecoveryCodes(user.userId, dto.code, meta(req));
  }
}
