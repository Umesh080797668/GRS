import { ApiPropertyOptional } from '@nestjs/swagger';
import { Allow, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Request payload for client activity heartbeat pings.
 */
export class HeartbeatDto {
  @ApiPropertyOptional({
    description: 'Device identifier for attribution across platforms',
    maxLength: 100,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceId?: string;

  // Device status (all optional, older apps send none). Deliberately not validated: a bad value is dropped in
  // DeviceHealthService, because rejecting the request would fail the keep-alive itself.

  @ApiPropertyOptional({ description: 'Installed app version' })
  @Allow()
  appVersion?: string;

  @ApiPropertyOptional({ description: 'full, sda, dc, cdc or team' })
  @Allow()
  flavor?: string;

  @ApiPropertyOptional({ description: 'Seconds since the last successful sync' })
  @Allow()
  lastSyncAgeSeconds?: number;

  @ApiPropertyOptional({ description: 'Free storage in MB' })
  @Allow()
  freeStorageMb?: number;

  @ApiPropertyOptional({ description: 'Battery charge, 0 to 100' })
  @Allow()
  batteryPercent?: number;

  @ApiPropertyOptional({ description: 'Items waiting to be sent' })
  @Allow()
  queueCount?: number;

  @ApiPropertyOptional({ description: 'Code of the last sync error; empty clears it' })
  @Allow()
  lastErrorCode?: string;
}
