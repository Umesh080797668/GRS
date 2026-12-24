import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const DEVICE_COMMANDS = ['lock', 'wipe'] as const;
export type DeviceCommandName = (typeof DEVICE_COMMANDS)[number];

/** Signals the app may report about its own integrity. Allow-listed so the endpoint cannot store arbitrary data. */
export const INTEGRITY_SIGNALS = [
  'su_binary',
  'root_manager_app',
  'test_keys',
  'debuggable_build',
  'emulator',
  'hooking_framework',
  'writable_system',
] as const;
export type IntegritySignal = (typeof INTEGRITY_SIGNALS)[number];

export class IssueDeviceCommandDto {
  @ApiProperty({ enum: DEVICE_COMMANDS })
  @IsIn(DEVICE_COMMANDS)
  command!: DeviceCommandName;

  @ApiPropertyOptional({
    description:
      'App installation id (the `device_id` the app sends with sync pushes). Omit to target every device of the account.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  device_id?: string;

  @ApiPropertyOptional({
    description: 'Why the command was issued (shown in the audit trail only).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  @ApiPropertyOptional({
    description:
      'Also sign the account out of every device immediately. Note: a device signed out this way can no longer fetch the command.',
  })
  @IsOptional()
  @IsBoolean()
  revoke_sessions?: boolean;
}

export class ReportIntegrityDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  device_id!: string;

  @ApiProperty({ enum: INTEGRITY_SIGNALS, isArray: true })
  @IsArray()
  @ArrayMaxSize(INTEGRITY_SIGNALS.length)
  @IsIn(INTEGRITY_SIGNALS, { each: true })
  signals!: IntegritySignal[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  app_version?: string;
}

export class DiagnosticEntryDto {
  @ApiProperty({
    description: 'Short machine name, e.g. flutter_error, native_exit:anr',
  })
  @IsString()
  @Matches(/^[A-Za-z0-9_:.-]{1,48}$/)
  category!: string;

  @ApiProperty({
    description:
      'Already scrubbed by the app and scrubbed again here. Truncated to 2000 characters.',
  })
  @IsString()
  @MaxLength(20000)
  message!: string;

  @ApiPropertyOptional({
    description: 'ISO timestamp from the device; clamped to the last 30 days.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  occurred_at?: string;
}

export class UploadDiagnosticsDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  device_id!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  app_version?: string;

  @ApiProperty({ type: [DiagnosticEntryDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DiagnosticEntryDto)
  entries!: DiagnosticEntryDto[];
}
