import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AccessLogInterceptor } from '../common/audit/access-log.interceptor';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import type { ScopeContext } from '../common/scope/scope.types';
import { UserRole } from '../common/scope/scope.types';
import {
  CreateExportBodyDto,
  ListExportsQueryDto,
  ReportPreviewQueryDto,
} from './dto/export.dto';
import { FeatureGuard, RequiresFeature } from '../config/feature.guard';
import { ExportJobService } from './export-job.service';
import { RateLimit } from '../common/security/rate-limit.guard';

@RateLimit({ limit: 10, windowSeconds: 60, bucket: 'export' })
@Controller('v1/exports')
@UseGuards(JwtAuthGuard, RolesGuard, FeatureGuard)
export class ExportController {
  constructor(private readonly exportJobService: ExportJobService) { }

  @Post()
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
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.exportJobService.createExportForCaller(
      caller,
      body,
    );
    if (result.status === 'queued' || result.status === 'running') {
      res.status(HttpStatus.ACCEPTED);
    } else {
      res.status(HttpStatus.CREATED);
    }
    return result;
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
}
