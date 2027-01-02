import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AccessLogInterceptor } from '../common/audit/access-log.interceptor';
import type { Request } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import type { ScopeContext } from '../common/scope/scope.types';
import { UserRole } from '../common/scope/scope.types';
import {
  CreateExportBodyDto,
  ListExportsQueryDto,
  RejectExportBodyDto,
  ReportPreviewQueryDto,
} from './dto/export.dto';
import { FeatureGuard, RequiresFeature } from '../config/feature.guard';
import { ExportJobService } from './export-job.service';
import { RateLimit } from '../common/security/rate-limit.guard';

/** Applies to actions. The dashboard polls the lists, so reads use the general limit. */
const EXPORT_LIMIT = { limit: 10, windowSeconds: 60, bucket: 'export' };

@Controller('v1/exports')
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
export class ExportController {
  constructor(private readonly exportJobService: ExportJobService) { }

  /** Creates a request waiting for approval. Nothing runs here (D20). */
  @Post()
  @RateLimit(EXPORT_LIMIT)
  @RequiresFeature('export')
  @Roles(
    UserRole.cdc_secretary,
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async createExport(
    @CurrentUser() caller: ScopeContext,
    @Body() body: CreateExportBodyDto,
  ) {
    return this.exportJobService.createExportForCaller(caller, body);
  }

  @UseInterceptors(AccessLogInterceptor)
  @Get('preview')
  @Roles(
    UserRole.cdc_secretary,
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async getReportPreview(
    @CurrentUser() caller: ScopeContext,
    @Query() query: ReportPreviewQueryDto,
  ) {
    return this.exportJobService.getReportPreview(caller, query);
  }

  @Get()
  @Roles(
    UserRole.cdc_secretary,
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async listExports(
    @CurrentUser() caller: ScopeContext,
    @Query() query: ListExportsQueryDto,
  ) {
    return this.exportJobService.listExportsForCaller(caller, query);
  }

  /** Declared before ':id' so that "approvals" is not read as a job id. */
  @Get('approvals')
  @Roles(
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async listApprovals(@CurrentUser() caller: ScopeContext) {
    return this.exportJobService.listApprovalsForCaller(caller);
  }

  @Get(':id')
  @RequiresFeature('export')
  @HttpCode(HttpStatus.OK)
  @Roles(
    UserRole.cdc_secretary,
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async getExport(
    @CurrentUser() caller: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.exportJobService.getExportJobForCaller(caller, id);
  }

  @Post(':id/approve')
  @RateLimit({ limit: 30, windowSeconds: 60, bucket: 'export-decide' })
  @RequiresFeature('export')
  @HttpCode(HttpStatus.OK)
  @Roles(
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async approveExport(
    @CurrentUser() caller: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.exportJobService.approveExport(caller, id);
  }

  @Post(':id/reject')
  @RateLimit({ limit: 30, windowSeconds: 60, bucket: 'export-decide' })
  @HttpCode(HttpStatus.OK)
  @Roles(
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async rejectExport(
    @CurrentUser() caller: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectExportBodyDto,
  ) {
    return this.exportJobService.rejectExport(caller, id, body.note);
  }

  @Post(':id/download')
  @RateLimit(EXPORT_LIMIT)
  @RequiresFeature('export')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Roles(
    UserRole.cdc_secretary,
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  async downloadExport(
    @CurrentUser() caller: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.exportJobService.downloadExport(caller, id, {
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    });
  }
}
