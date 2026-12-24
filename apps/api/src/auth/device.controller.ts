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
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from './jwt-auth.guard';
import { CurrentUser } from './current-user.decorator';
import type { ScopeContext } from '../common/scope/scope.types';
import { DeviceCommandsService } from './device-commands.service';
import { DeviceDiagnosticsService } from './device-diagnostics.service';
import {
  ReportIntegrityDto,
  UploadDiagnosticsDto,
} from './dto/device-command.dto';

/** Endpoints the mobile app calls about itself (any authenticated account). */
@ApiTags('device')
@ApiBearerAuth()
@Controller('v1/device')
@UseGuards(JwtAuthGuard)
export class DeviceController {
  constructor(
    private readonly commands: DeviceCommandsService,
    private readonly diagnostics: DeviceDiagnosticsService,
  ) { }

  @Get('commands')
  @ApiOperation({
    summary: 'Pending remote lock/wipe commands for this device',
  })
  @ApiQuery({ name: 'device_id', required: false })
  async pending(
    @CurrentUser() user: ScopeContext,
    @Query('device_id') deviceId?: string,
  ) {
    const commands = await this.commands.pendingFor(
      user.userId,
      deviceId?.slice(0, 64) || undefined,
    );
    return { commands };
  }

  @Post('commands/:id/ack')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Confirm a remote command was executed on this device',
  })
  async ack(
    @CurrentUser() user: ScopeContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('device_id') deviceId?: string,
  ) {
    return this.commands.acknowledge(
      user.userId,
      id,
      deviceId?.slice(0, 64) || undefined,
    );
  }

  @Post('integrity')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Report root/tamper indicators detected by the app',
  })
  async integrity(
    @CurrentUser() user: ScopeContext,
    @Body() dto: ReportIntegrityDto,
    @Req() req: Request,
  ) {
    return this.commands.reportIntegrity(
      user.userId,
      {
        deviceId: dto.device_id,
        signals: dto.signals,
        appVersion: dto.app_version,
      },
      { ip: req.ip ?? null, userAgent: req.headers['user-agent'] ?? null },
    );
  }

  @Post('diagnostics')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Upload scrubbed crash / ANR / error reports (max 20 per call)',
  })
  async uploadDiagnostics(
    @CurrentUser() user: ScopeContext,
    @Body() dto: UploadDiagnosticsDto,
  ) {
    return this.diagnostics.ingest(user.userId, {
      deviceId: dto.device_id,
      appVersion: dto.app_version,
      entries: dto.entries,
    });
  }
}
