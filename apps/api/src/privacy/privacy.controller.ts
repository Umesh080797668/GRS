import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsDateString, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { RateLimit } from '../common/security/rate-limit.guard';
import { PrivacyService } from './privacy.service';

class AnonymiseDto {
  @IsDateString()
  before!: string;

  /** Defaults to true: only counts what would be anonymised. */
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

class EraseSubjectDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  reason!: string;
}

@ApiTags('privacy')
@ApiBearerAuth()
@Controller('v1/privacy')
@UseGuards(JwtAuthGuard, RolesGuard)
@RateLimit({ limit: 10, windowSeconds: 60, bucket: 'privacy' })
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) { }

  @Get('subjects/:clientId/export')
  @Roles(UserRole.super_admin, UserRole.admin)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Subject access request: everything held about one person' })
  exportSubject(
    @CurrentUser() user: ScopeContext,
    @Param('clientId', new ParseUUIDPipe()) clientId: string,
    @Req() req: any,
  ) {
    return this.privacy.exportSubject(clientId, user.userId, { ip: req?.ip, userAgent: req?.headers?.['user-agent'] });
  }

  @Post('subjects/:clientId/erase')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.super_admin, UserRole.admin)
  @ApiOperation({ summary: 'Erasure request: remove personal identifiers, keep anonymous statistics' })
  eraseSubject(
    @CurrentUser() user: ScopeContext,
    @Param('clientId', new ParseUUIDPipe()) clientId: string,
    @Body() dto: EraseSubjectDto,
    @Req() req: any,
  ) {
    return this.privacy.eraseSubject(clientId, user.userId, dto.reason, {
      ip: req?.ip,
      userAgent: req?.headers?.['user-agent'],
    });
  }

  @Post('retention/anonymise')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.super_admin)
  @ApiOperation({
    summary:
      'Retention: anonymise every record created before a date (dry run by default; call repeatedly until remaining is 0)',
  })
  anonymise(@CurrentUser() user: ScopeContext, @Body() dto: AnonymiseDto, @Req() req: any) {
    return this.privacy.anonymiseCreatedBefore(
      new Date(dto.before),
      user.userId,
      { dryRun: dto.dryRun },
      { ip: req?.ip, userAgent: req?.headers?.['user-agent'] },
    );
  }
}
