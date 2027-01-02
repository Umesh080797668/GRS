import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery } from '@nestjs/swagger';
import { StatsService } from './stats.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../common/scope/scope.types';
import { CurrentUser } from '../auth/current-user.decorator';
import type { ScopeContext } from '../common/scope/scope.types';
import { GetProgressDto } from './dto/get-progress.dto';
import { RateLimit } from '../common/security/rate-limit.guard';

@RateLimit({ limit: 60, windowSeconds: 60, bucket: 'report' })
@Controller('v1/stats')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StatsController {
  constructor(private readonly statsService: StatsService) { }

  @Get('skills-demand')
  @Roles(UserRole.sda, UserRole.dc, UserRole.cg, UserRole.admin, UserRole.super_admin)
  @ApiQuery({ name: 'level', required: true, enum: ['district', 'ds'] })
  async getSkillsDemand(@CurrentUser() user: ScopeContext, @Query('level') level?: 'district' | 'ds') {
    return this.statsService.getSkillsDemand(user, level);
  }

  /** Registered people per district, per DS division of a district, or per GN division of a DS. */
  @Get('map')
  @Roles(UserRole.cdc_secretary, UserRole.sda, UserRole.dc, UserRole.cg, UserRole.admin, UserRole.super_admin)
  @ApiOperation({ summary: 'Registered people per area' })
  @ApiQuery({ name: 'districtId', required: false, type: String })
  @ApiQuery({ name: 'dsId', required: false, type: String })
  async getMap(@CurrentUser() user: ScopeContext, @Query('districtId') districtId?: string, @Query('dsId') dsId?: string) {
    return this.statsService.getMapCounts(user, districtId, dsId);
  }

  /** Household coverage for the GIS map. Counts only, never coordinates (D19). */
  @Get('coverage-map')
  @Roles(UserRole.cdc_secretary, UserRole.sda, UserRole.dc, UserRole.cg, UserRole.admin, UserRole.super_admin)
  @ApiOperation({ summary: 'Household coverage per area' })
  @ApiQuery({ name: 'districtId', required: false, type: String })
  async getCoverageMap(@CurrentUser() user: ScopeContext, @Query('districtId') districtId?: string) {
    return this.statsService.getCoverageMap(user, districtId);
  }

  @Get('progress')
  @Roles(
    UserRole.team_member,
    UserRole.cdc_secretary,
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async getProgress(
    @CurrentUser() user: ScopeContext,
    @Query() query: GetProgressDto,
  ) {
    return this.statsService.getProgress(user, query);
  }
}
