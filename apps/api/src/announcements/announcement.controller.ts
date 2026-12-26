import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { CreateAnnouncementDto } from './announcement.dto';
import { AnnouncementService } from './announcement.service';

@ApiTags('announcements')
@ApiBearerAuth()
@Controller('v1/announcements')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnnouncementController {
  constructor(private readonly service: AnnouncementService) { }

  @Roles(UserRole.team_member, UserRole.cdc_secretary, UserRole.sda, UserRole.super_admin)
  @Get()
  list(@CurrentUser() user: ScopeContext) {
    return this.service.list(user);
  }

  @Roles(UserRole.sda, UserRole.super_admin)
  @Get('suggestions')
  suggestions(@CurrentUser() user: ScopeContext) {
    return this.service.suggestions(user);
  }

  @Roles(UserRole.sda, UserRole.super_admin)
  @Post()
  create(@CurrentUser() user: ScopeContext, @Body() dto: CreateAnnouncementDto) {
    return this.service.create(user, dto);
  }

  @Roles(UserRole.team_member, UserRole.cdc_secretary, UserRole.sda, UserRole.super_admin)
  @Post(':id/read')
  markRead(@CurrentUser() user: ScopeContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.markRead(user, id);
  }

  @Roles(UserRole.sda, UserRole.super_admin)
  @Delete(':id')
  remove(@CurrentUser() user: ScopeContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(user, id);
  }
}
