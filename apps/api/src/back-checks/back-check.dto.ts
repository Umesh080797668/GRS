import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const OUTCOMES = [
  'confirmed',
  'needs_correction',
  'not_reached',
] as const;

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
}

export class CompleteBackCheckDto {
  @IsIn(OUTCOMES)
  outcome!: (typeof OUTCOMES)[number];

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

export class ReviewQueueDto extends QueueQueryDto {
  @IsIn(['back_check', 'no_action'])
  action!: 'back_check' | 'no_action';
}
