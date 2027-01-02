import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsBoolean,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

export class ListDsDto {
  @IsUUID()
  @IsOptional()
  districtId?: string;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  limit?: number;

  @IsUUID()
  @IsOptional()
  cursor?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeTotal?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeCount?: boolean;
}

export class ListGnDto {
  @IsUUID()
  @IsOptional()
  dsId?: string;

  @IsInt()
  @Min(1)
  @Max(1000)
  @IsOptional()
  @Type(() => Number)
  limit?: number;

  @IsUUID()
  @IsOptional()
  cursor?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeTotal?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeCount?: boolean;
}

export class ListTeamsDto {
  @IsUUID()
  @IsOptional()
  gnId?: string;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  limit?: number;

  @IsUUID()
  @IsOptional()
  cursor?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeTotal?: boolean;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  includeCount?: boolean;
}

export class CreateDsDto {
  @IsUUID()
  @IsNotEmpty()
  districtId: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty()
  @MaxLength(100)
  nameEn: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @MaxLength(100)
  nameSi?: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @MaxLength(100)
  nameTa?: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @MaxLength(255)
  sdoName?: string;
}

export class UpdateDsDto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsNotEmpty()
  @MaxLength(100)
  nameEn?: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @MaxLength(100)
  nameSi?: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @MaxLength(100)
  nameTa?: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @MaxLength(255)
  sdoName?: string;
}

export class CreateGnDto {
  @IsUUID()
  @IsNotEmpty()
  dsId: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty()
  @MaxLength(50)
  gnNumber: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty()
  @MaxLength(100)
  gnName: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  secretaryName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  secretaryContact?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  secretaryEmail?: string;
}

export class UpdateGnDto {
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsNotEmpty()
  @MaxLength(50)
  gnNumber?: string;

  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsNotEmpty()
  @MaxLength(100)
  gnName?: string;

  /** Boundary outline for the GIS map; null clears it. Admins only. */
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @MaxLength(320)
  gnCode?: string | null;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  secretaryName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  secretaryContact?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  secretaryEmail?: string;
}

export class CreateTeamDto {
  @IsUUID()
  @IsNotEmpty()
  gnId: string;

  @IsInt()
  @Min(1)
  teamNo: number;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  maxMembers?: number = 10;
}

export class UpdateTeamDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  teamNo?: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  maxMembers?: number;

  @IsUUID()
  @IsOptional()
  leaderId?: string;
}

export class ImportPilotAreaCsvDto {
  @IsString()
  @IsNotEmpty()
  csvContent: string;

  @IsBoolean()
  @IsOptional()
  dryRun?: boolean;
}
