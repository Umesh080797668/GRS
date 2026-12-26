import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNotEmpty, IsObject, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import type { Question } from './form-rules';

export class DraftFormDto {
  @IsString() @IsNotEmpty() @MaxLength(150) title!: string;
  @IsIn(['client', 'household']) target!: 'client' | 'household';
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
}

export class AnswersDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => AnswerDto) items!: AnswerDto[];
}
