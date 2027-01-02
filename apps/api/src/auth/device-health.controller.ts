import {
  BadRequestException,
  Controller,
  Get,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { CurrentUser } from './current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import {
  DEVICE_PROBLEMS,
  DeviceArea,
  DeviceHealthService,
  DeviceProblem,
} from './device-health.service';

/** The area whose phones a caller supports. Fails closed when an area officer has no area. */
export function supportArea(user: ScopeContext): DeviceArea {
  if (user.role === UserRole.sda && user.dsId) return { dsId: user.dsId };
  if (user.role === UserRole.dc && user.districtId)
    return { districtId: user.districtId };
  if (
    user.role === UserRole.cg ||
    user.role === UserRole.admin ||
    user.role === UserRole.super_admin
  )
    return {};
  throw new BadRequestException({
    code: 'NO_ASSIGNED_AREA',
    message: 'Your account has no assigned area',
  });
}

@ApiTags('device-health')
@ApiBearerAuth()
@Controller('v1/device-health')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DeviceHealthController {
  constructor(private readonly health: DeviceHealthService) { }

  @Get()
  @Roles(
    UserRole.sda,
    UserRole.dc,
    UserRole.cg,
    UserRole.admin,
    UserRole.super_admin,
  )
  @ApiOperation({
    summary:
      'Staff phones in your area and which are silent, stuck or outdated',
  })
  @ApiQuery({ name: 'problem', required: false, enum: DEVICE_PROBLEMS })
  async list(
    @CurrentUser() user: ScopeContext,
    @Query('problem') problem?: string,
  ) {
    const wanted = DEVICE_PROBLEMS.includes(problem as DeviceProblem)
      ? (problem as DeviceProblem)
      : undefined;
    return this.health.report(supportArea(user), wanted);
  }
}
