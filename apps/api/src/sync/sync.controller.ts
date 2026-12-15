import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  UseInterceptors,
} from '@nestjs/common';
import { AccessLogInterceptor } from '../common/audit/access-log.interceptor';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { SyncService } from './sync.service';
import { SyncAreaDto } from './dto/sync-area.dto';
import { SyncPushDto } from './dto/sync-push.dto';
import { SyncChangesDto } from './dto/sync-changes.dto';
import { RateLimit } from '../common/security/rate-limit.guard';

@ApiTags('sync')
@RateLimit({ limit: 120, windowSeconds: 60, bucket: 'sync' })
@Controller('v1/sync')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class SyncController {
  constructor(private readonly syncService: SyncService) { }

  @UseInterceptors(AccessLogInterceptor)
  @Get('area')
  @Roles(UserRole.team_member, UserRole.cdc_secretary)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Download initial area data (paged, resumable, houses + own scope lookups)',
  })
  @ApiResponse({
    status: 200,
    description: 'Paged households and active lookups returned',
  })
  async downloadArea(
    @CurrentUser() user: ScopeContext,
    @Query() query: SyncAreaDto,
  ) {
    return this.syncService.getAreaData(
      user,
      query.cursor,
      query.limit,
      query.gnId,
    );
  }

  @UseInterceptors(AccessLogInterceptor)
  @Get('changes')
  @Roles(UserRole.team_member, UserRole.cdc_secretary)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Incremental sync delta since cursor (called on open and sync now)',
  })
  @ApiResponse({
    status: 200,
    description: 'Updated and deleted households since timestamp returned',
  })
  async getChanges(
    @CurrentUser() user: ScopeContext,
    @Query() query: SyncChangesDto,
  ) {
    return this.syncService.getChanges(
      user,
      query.since,
      query.cursor,
      query.limit,
    );
  }

  @Post('push')
  @Roles(UserRole.team_member, UserRole.cdc_secretary)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Bulk upsert client records (per-record results, revision guard)',
  })
  @ApiResponse({
    status: 200,
    description: 'Per-record sync status results returned',
  })
  async pushSync(@CurrentUser() user: ScopeContext, @Body() dto: SyncPushDto) {
    return this.syncService.pushRecords(user, dto);
  }
}
