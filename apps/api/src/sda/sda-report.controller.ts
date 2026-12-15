import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { SdaReportService } from './sda-report.service';
import { SdaReportQueryDto } from './dto/sda.dto';
import { RateLimit } from '../common/security/rate-limit.guard';

/** Report over the four SDA forms: SDA sees own DS; super admin picks a DS, district or all. */
@RateLimit({ limit: 20, windowSeconds: 60, bucket: 'report' })
@Controller('v1/sda-report')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.sda, UserRole.super_admin)
export class SdaReportController {
  constructor(private readonly report: SdaReportService) { }

  @Get()
  getReport(@CurrentUser() user: ScopeContext, @Query() query: SdaReportQueryDto) {
    return this.report.build(user, query);
  }
}
