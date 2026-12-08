import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../common/scope/scope.types';
import { SdaAdminService } from './sda-admin.service';
import { SdaAdminDsQueryDto, SdaAdminOverviewQueryDto } from './dto/sda.dto';

/** Read-only view of every DS division's SDA records for the super admin. */
@Controller('v1/sda-admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.super_admin)
export class SdaAdminController {
  constructor(private readonly admin: SdaAdminService) { }

  @Get('overview')
  overview(@Query() q: SdaAdminOverviewQueryDto) {
    return this.admin.overview(q.districtId, q.year);
  }

  @Get('pethikada')
  pethikada(@Query() q: SdaAdminDsQueryDto) {
    return this.admin.pethikada(q.dsId);
  }

  @Get('plan')
  plan(@Query() q: SdaAdminDsQueryDto) {
    return this.admin.planFor(q.dsId, q.year);
  }

  @Get('activities')
  activities(@Query() q: SdaAdminDsQueryDto) {
    return this.admin.entriesFor(q.dsId, 'activity', q.month);
  }

  @Get('upcoming')
  upcoming(@Query() q: SdaAdminDsQueryDto) {
    return this.admin.entriesFor(q.dsId, 'upcoming', q.month);
  }
}
