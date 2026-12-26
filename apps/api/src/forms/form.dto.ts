import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNotEmpty, IsObject, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { FORM_TARGETS, type Question } from './form-rules';

export class DraftFormDto {
  @IsString() @IsNotEmpty() @MaxLength(150) title!: string;
  @IsIn(FORM_TARGETS as unknown as string[]) target!: (typeof FORM_TARGETS)[number];
  @IsArray() @ArrayMaxSize(30) questions!: Question[];
}

export class PilotDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(25) @IsUUID('all', { each: true }) gnIds!: string[];
}

export class AnswerDto {
  @IsIn(['client', 'household']) target!: 'client' | 'household';
  @IsUUID() subjectId!: string;
  @IsUUID() formVersionId!: string;
  @IsObject() answers!: Record<string, unknown>;
  /** Why a saved client record is being corrected. Kept in the audit history. */
  @IsOptional() @IsString() @MaxLength(255) reason?: string;
  /** The answers the editor started from. A different saved value returns "conflict". */
  @IsOptional() @IsObject() base?: Record<string, unknown>;
}

export class AnswersDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => AnswerDto) items!: AnswerDto[];
}

export class LookupAnswersDto {
  @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true }) clientIds!: string[];
}
