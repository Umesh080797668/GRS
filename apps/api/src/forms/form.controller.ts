import { Body, Controller, Get, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { AnswersDto, DraftFormDto, LookupAnswersDto, PilotDto } from './form.dto';
import { FeatureGuard, RequiresFeature } from '../config/feature.guard';
import { FormService } from './form.service';
import type { Lang } from './form-answers';

const LANG = new ParseEnumPipe(['en', 'si', 'ta'], { optional: true });

@ApiTags('forms')
@ApiBearerAuth()
@Controller('v1/forms')
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
export class FormController {
  constructor(private readonly service: FormService) { }

  @Roles(UserRole.team_member, UserRole.cdc_secretary, UserRole.sda, UserRole.dc, UserRole.cg, UserRole.admin, UserRole.super_admin)
  @Get('active')
  active() { return this.service.active(); }

  @Roles(UserRole.team_member, UserRole.cdc_secretary, UserRole.sda, UserRole.admin, UserRole.super_admin)
  @Put('answers')
  answers(@CurrentUser() user: ScopeContext, @Body() dto: AnswersDto) { return this.service.saveAnswers(user, dto); }

  @Roles(UserRole.cdc_secretary, UserRole.sda, UserRole.admin, UserRole.super_admin)
  @Post('answers/lookup')
  @HttpCode(200)
  lookup(@CurrentUser() user: ScopeContext, @Body() dto: LookupAnswersDto) { return this.service.lookup(user, dto.clientIds); }

  @Roles(UserRole.team_member, UserRole.cdc_secretary, UserRole.sda, UserRole.dc, UserRole.cg, UserRole.admin, UserRole.super_admin)
  @Get('answers/:target/:id')
  answersFor(
    @CurrentUser() user: ScopeContext,
    @Param('target', new ParseEnumPipe(['client', 'household'])) target: 'client' | 'household',
    @Param('id', ParseUUIDPipe) id: string,
  ) { return this.service.answersFor(user, target, id); }

  @Roles(UserRole.admin, UserRole.super_admin)
  @Get()
  list() { return this.service.list(); }

  @Roles(UserRole.cdc_secretary, UserRole.sda, UserRole.dc, UserRole.cg, UserRole.admin, UserRole.super_admin)
  @Get('results')
  results(@CurrentUser() user: ScopeContext, @Query('lang', LANG) lang?: Lang) { return this.service.results(user, lang); }

  @Roles(UserRole.cdc_secretary, UserRole.sda, UserRole.dc, UserRole.cg, UserRole.admin, UserRole.super_admin)
  @Get('export')
  @RequiresFeature('export')
  exportRows(@CurrentUser() user: ScopeContext, @Query('lang', LANG) lang?: Lang) { return this.service.exportRows(user, lang); }

  @Roles(UserRole.super_admin)
  @Post()
  create(@CurrentUser() user: ScopeContext, @Body() dto: DraftFormDto) { return this.service.createDraft(user, dto); }

  @Roles(UserRole.super_admin)
  @Post(':id/pilot')
  pilot(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PilotDto) { return this.service.pilot(id, dto.gnIds); }

  @Roles(UserRole.super_admin)
  @Post(':id/release')
  release(@Param('id', ParseUUIDPipe) id: string) { return this.service.release(id); }

  @Roles(UserRole.super_admin)
  @Post(':id/stop')
  stop(@Param('id', ParseUUIDPipe) id: string) { return this.service.stop(id); }
}
