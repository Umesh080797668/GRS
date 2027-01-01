import { Body, Controller, Get, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import {
  LatestVisitsDto,
  RecordVisitsDto,
  SetTargetsDto,
} from './visit.dto';
import { VisitService } from './visit.service';

@ApiTags('visits')
@ApiBearerAuth()
@Controller('v1/visits')
@UseGuards(JwtAuthGuard, RolesGuard)
export class VisitController {
  constructor(private readonly service: VisitService) { }

  @Roles(UserRole.team_member, UserRole.cdc_secretary)
  @Post()
  record(@CurrentUser() user: ScopeContext, @Body() dto: RecordVisitsDto) {
    return this.service.record(user, dto);
  }

  /** Lets a phone see visits its teammates recorded. */
  @Roles(UserRole.team_member, UserRole.cdc_secretary)
  @Get()
  latest(@CurrentUser() user: ScopeContext, @Query() query: LatestVisitsDto) {
    return this.service.latest(user, query.after);
  }

  @Roles(UserRole.cdc_secretary, UserRole.sda, UserRole.super_admin)
  @Get('coverage')
  coverage(@CurrentUser() user: ScopeContext) {
    return this.service.coverage(user);
  }

  @Roles(UserRole.sda, UserRole.super_admin)
  @Get('redeployment')
  redeployment(@CurrentUser() user: ScopeContext) {
    return this.service.redeployment(user);
  }

  @Roles(UserRole.sda, UserRole.super_admin)
  @Get('forecast')
  forecast(@CurrentUser() user: ScopeContext) {
    return this.service.forecast(user);
  }

  @Roles(UserRole.sda, UserRole.super_admin)
  @Put('targets')
  setTargets(@CurrentUser() user: ScopeContext, @Body() dto: SetTargetsDto) {
    return this.service.setTargets(user, dto);
  }
}
