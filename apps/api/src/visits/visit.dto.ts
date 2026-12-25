import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export const VISIT_OUTCOMES = [
  'interviewed',
  'partly',
  'nobody_home',
  'refused',
  'vacant',
] as const;
export const MISSED_REASONS = ['at_work', 'studying', 'away', 'other'] as const;

export class VisitDto {
  @IsUUID()
  id!: string;

  @IsUUID()
  householdId!: string;

  @IsIn(VISIT_OUTCOMES)
  outcome!: (typeof VISIT_OUTCOMES)[number];

  @IsISO8601()
  visitedAt!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  missedCount?: number;

  @IsOptional()
  @IsIn(MISSED_REASONS)
  missedReason?: (typeof MISSED_REASONS)[number];

  @IsOptional()
  @IsISO8601()
  revisitAt?: string;
}

export class RecordVisitsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => VisitDto)
  visits!: VisitDto[];
}
