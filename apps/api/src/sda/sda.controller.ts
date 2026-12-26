import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { DcDsGuard } from './dc-ds.guard';
import { SdaExtraService } from './sda-extra.service';
import { requireSdaDs } from './sda-scope';
import { SdaContextService } from './sda-context.service';
import { SdaPethikadaService } from './sda-pethikada.service';
import { SdaPlanService } from './sda-plan.service';
import { SdaEntriesService } from './sda-entries.service';
import {
  CreateEntryDto,
  CreateInstituteDto,
  CreateSchoolDto,
  CreateUpcomingDto,
  GetPlanDto,
  ListEntriesDto,
  SavePlanDto,
  UpdateEntryDto,
  UpdateInstituteDto,
  UpdateSchoolDto,
  UpdateUpcomingDto,
  UpsertDsProfileDto,
} from './dto/sda.dto';

/** SDA (Level 3) data-entry modules. Every route is limited to the caller's own DS division. */
@Controller('v1/sda')
@UseGuards(JwtAuthGuard, RolesGuard, DcDsGuard)
@Roles(UserRole.sda, UserRole.dc)
export class SdaController {
  constructor(
    private readonly contextService: SdaContextService,
    private readonly pethikada: SdaPethikadaService,
    private readonly plan: SdaPlanService,
    private readonly entries: SdaEntriesService,
    private readonly extra: SdaExtraService,
  ) { }

  // ---- Reference -------------------------------------------------------------

  @Get('programmes')
  getProgrammes() {
    return this.contextService.getProgrammes();
  }

  @Get('ds-divisions')
  getDsDivisions(@CurrentUser() user: ScopeContext) {
    return this.contextService.getDsDivisions(user);
  }

  @Get('context')
  getContext(@CurrentUser() user: ScopeContext) {
    return this.contextService.getContext(user);
  }

  /** Extra questions of each SDA form for the caller's DS. */
  @Get('forms')
  getForms(@CurrentUser() user: ScopeContext) {
    return this.extra.activeForms(requireSdaDs(user));
  }

  // ---- Sampath Pethikada update ------------------------------------------------

  @Get('pethikada')
  getPethikada(@CurrentUser() user: ScopeContext) {
    return this.pethikada.getAll(user);
  }

  @Put('pethikada/profile')
  upsertProfile(@CurrentUser() user: ScopeContext, @Body() dto: UpsertDsProfileDto) {
    return this.pethikada.upsertProfile(user, dto);
  }

  @Post('pethikada/schools')
  createSchool(@CurrentUser() user: ScopeContext, @Body() dto: CreateSchoolDto) {
    return this.pethikada.createSchool(user, dto);
  }

  @Patch('pethikada/schools/:id')
  updateSchool(
    @CurrentUser() user: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSchoolDto,
  ) {
    return this.pethikada.updateSchool(user, id, dto);
  }

  @Delete('pethikada/schools/:id')
  deleteSchool(@CurrentUser() user: ScopeContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pethikada.deleteSchool(user, id);
  }

  @Post('pethikada/institutes')
  createInstitute(@CurrentUser() user: ScopeContext, @Body() dto: CreateInstituteDto) {
    return this.pethikada.createInstitute(user, dto);
  }

  @Patch('pethikada/institutes/:id')
  updateInstitute(
    @CurrentUser() user: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInstituteDto,
  ) {
    return this.pethikada.updateInstitute(user, id, dto);
  }

  @Delete('pethikada/institutes/:id')
  deleteInstitute(@CurrentUser() user: ScopeContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pethikada.deleteInstitute(user, id);
  }

  // ---- Monthly programme plan ----------------------------------------------------

  @Get('plan')
  getPlan(@CurrentUser() user: ScopeContext, @Query() query: GetPlanDto) {
    return this.plan.getPlan(user, query.year);
  }

  @Put('plan')
  savePlan(@CurrentUser() user: ScopeContext, @Body() dto: SavePlanDto) {
    return this.plan.savePlan(user, dto);
  }

  // ---- Activities (done) ---------------------------------------------------------

  @Get('activities')
  listActivities(@CurrentUser() user: ScopeContext, @Query() query: ListEntriesDto) {
    return this.entries.list(user, 'activity', query.month);
  }

  @Post('activities')
  createActivity(@CurrentUser() user: ScopeContext, @Body() dto: CreateEntryDto) {
    return this.entries.create(user, 'activity', dto);
  }

  @Patch('activities/:id')
  updateActivity(
    @CurrentUser() user: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEntryDto,
  ) {
    return this.entries.update(user, 'activity', id, dto);
  }

  @Delete('activities/:id')
  deleteActivity(@CurrentUser() user: ScopeContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.entries.remove(user, 'activity', id);
  }

  // ---- Upcoming programmes ---------------------------------------------------------

  @Get('upcoming')
  listUpcoming(@CurrentUser() user: ScopeContext, @Query() query: ListEntriesDto) {
    return this.entries.list(user, 'upcoming', query.month);
  }

  @Post('upcoming')
  createUpcoming(@CurrentUser() user: ScopeContext, @Body() dto: CreateUpcomingDto) {
    return this.entries.create(user, 'upcoming', dto);
  }

  @Patch('upcoming/:id')
  updateUpcoming(
    @CurrentUser() user: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUpcomingDto,
  ) {
    return this.entries.update(user, 'upcoming', id, dto);
  }

  @Delete('upcoming/:id')
  deleteUpcoming(@CurrentUser() user: ScopeContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.entries.remove(user, 'upcoming', id);
  }
}
