import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export const OUTCOMES = [
  'confirmed',
  'needs_correction',
  'not_reached',
] as const;

/** Why a record needs correction. A fixed list, so that reasons can be counted. */
export const RETURN_REASONS = [
  'wrong_name',
  'wrong_age',
  'wrong_phone',
  'wrong_education',
  'wrong_job',
  'wrong_benefits',
  'duplicate_record',
  'wrong_household',
  'other',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export class StartRoundDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(50)
  random?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  risk?: number;
}

export class ListBackChecksDto {
  @IsOptional()
  @IsIn(['open', 'done'])
  status?: 'open' | 'done';

  /** Items already shown; the next page starts after them. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class CompleteBackCheckDto {
  @IsIn(OUTCOMES)
  outcome!: (typeof OUTCOMES)[number];

  /** Required when the outcome is needs_correction, ignored otherwise. */
  @ValidateIf((dto: CompleteBackCheckDto) => dto.outcome === 'needs_correction')
  @IsIn(RETURN_REASONS)
  returnReason?: ReturnReason;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class QueueQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

export class ReturnReasonsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(365)
  days?: number;
}

export class ReviewQueueDto extends QueueQueryDto {
  @IsIn(['back_check', 'no_action'])
  action!: 'back_check' | 'no_action';
}
