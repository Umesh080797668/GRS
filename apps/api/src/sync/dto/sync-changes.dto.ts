import { IsOptional, IsString, IsInt, Min, Max, IsISO8601 } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class SyncChangesDto {
  @ApiPropertyOptional({
    description:
      'ISO-8601 timestamp of last sync cursor. Returns changes since this timestamp.',
  })
  @IsOptional()
  @IsISO8601()
  since?: string;

  @ApiPropertyOptional({
    description:
      'Resumable pagination cursor (UUID of last received household in changes feed)',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({
    description:
      'Maximum number of updated households per page (default 500, max 1000)',
    default: 500,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number = 500;
}

export interface SyncChangesResponse {
  serverTime: string;
  households: any[];
  deletedHouseholds: Array<{
    id: string;
    deletedAt: string;
    deletedReason?: string | null;
  }>;
  clients: any[];
  /** IDs of permanently deleted clients; devices remove their local copy. */
  deletedClients: string[];
  nextCursor?: string | null;
  hasMore: boolean;
}
