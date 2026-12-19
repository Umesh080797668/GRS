import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../common/scope/scope.types';
import { RateLimit } from '../common/security/rate-limit.guard';
import { AuditFeedService } from './audit-feed.service';
import { ActorSummaryDto, ListAuditFeedDto, SearchActorsDto } from './audit-feed.dto';

/**
 * Super-admin audit trail: everything every user did, in one place.
 * Read-only. Every call here is itself recorded in user_action_log (see ActionLogInterceptor).
 * Internal ops surface: excluded from the published OpenAPI contract.
 */
@ApiExcludeController()
@RateLimit({ limit: 120, windowSeconds: 60, bucket: 'admin-audit' })
@Controller('v1/admin/audit')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.super_admin)
export class AuditController {
  constructor(private readonly feed: AuditFeedService) { }

  @Get('actions')
  list(@Query() query: ListAuditFeedDto) {
    return this.feed.list(query);
  }

  @Get('actors')
  actors(@Query() query: SearchActorsDto) {
    return this.feed.searchActors(query.q);
  }

  @Get('actors/:id/summary')
  summary(@Param('id', new ParseUUIDPipe()) id: string, @Query() query: ActorSummaryDto) {
    return this.feed.actorSummary(id, query.days ?? 30);
  }
}
