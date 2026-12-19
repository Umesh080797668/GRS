import { Transform, Type } from 'class-transformer';
import { IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export const AUDIT_SOURCES = ['action', 'read', 'account', 'client', 'security', 'session'] as const;
export type AuditSource = (typeof AUDIT_SOURCES)[number];

export class ListAuditFeedDto {
  /** Restrict to one user's actions. */
  @IsOptional()
  @IsUUID()
  actorId?: string;

  /** Comma separated subset of: action, read, account, client, security, session. Default: all. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').map((s) => s.trim()).filter(Boolean) : value))
  @IsArray()
  @IsIn(AUDIT_SOURCES, { each: true })
  sources?: AuditSource[];

  /** Inclusive lower bound (ISO 8601). Default: 7 days ago. */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Inclusive upper bound (ISO 8601). Default: now. */
  @IsOptional()
  @IsDateString()
  to?: string;

  /** Matches the action text (method + route, event name). */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  /** Actions on one record (UUID). */
  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsOptional()
  @IsIn(['success', 'failure'])
  outcome?: 'success' | 'failure';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class SearchActorsDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
}

export class ActorSummaryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number;
}
