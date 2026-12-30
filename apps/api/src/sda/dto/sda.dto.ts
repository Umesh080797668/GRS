import { CANONICAL_LOOKUPS } from '../../lookups/lookup.data';
import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const SDA_MEDIUMS = [
  'sinhala',
  'tamil',
  'english',
  'sinhala_tamil',
  'tamil_english',
  'sinhala_english',
  'trilingual',
] as const;
export const SDA_SCHOOL_TYPES = ['government', 'private', 'semi_government'] as const;
export const SDA_INSTITUTE_TYPES = ['government', 'private', 'semi_government', 'ngo'] as const;
export const SDA_AL_STREAMS = [
  'art',
  'mathematics',
  'bio_science',
  'commerce',
  'et',
  'bst',
  'vocational',
] as const;

/** Answers to the extra questions of one SDA form. */
export class ExtraDto {
  @IsUUID()
  formVersionId: string;

  @IsObject()
  answers: Record<string, unknown>;

  /** Sent back by clients that keep the version with the answers; ignored. */
  @IsOptional() @IsObject()
  form?: Record<string, unknown>;
}

export class WithExtraDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => ExtraDto)
  extra?: ExtraDto;
}

// -----------------------------------------------------------------------------
// Sampath Pethikada
// -----------------------------------------------------------------------------

export class UpsertDsProfileDto extends WithExtraDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  dataUpdatedOn?: string;

  /** Item 2.2 — no vocational institute in the division */
  @IsOptional()
  @IsBoolean()
  noVocationalInstitute?: boolean;

  /** Items 3.1 – 3.4 (number of industries per employee-size bucket) */
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  industriesLt50?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  industries50100?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  industries100500?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  industriesGt500?: number | null;

  /** Item 3.5 — no industries in the division */
  @IsOptional()
  @IsBoolean()
  noIndustries?: boolean;

  /** Item 4 */
  @IsOptional() @IsString() @MaxLength(4000)
  selfEmploymentOpportunities?: string | null;

  /** Item 5 */
  @IsOptional() @IsInt() @Min(0) @Max(100000000) @Type(() => Number)
  totalPopulation?: number | null;

  /** Item 6 */
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  gnDivisionCount?: number | null;
}

export class CreateSchoolDto extends WithExtraDto {
  @IsIn(SDA_SCHOOL_TYPES as unknown as string[])
  schoolType: string;

  @IsString() @IsNotEmpty() @MaxLength(255)
  name: string;

  @IsIn(SDA_MEDIUMS as unknown as string[])
  medium: string;

  @IsOptional() @IsBoolean()
  upToOl?: boolean;

  @IsOptional() @IsBoolean()
  upToAl?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(SDA_AL_STREAMS.length)
  @IsIn(SDA_AL_STREAMS as unknown as string[], { each: true })
  alStreams?: string[];

  /** "Art (Subject)" */
  @IsOptional() @IsString() @MaxLength(255)
  alArtSubjects?: string | null;

  /** "Vocational (Subject)" */
  @IsOptional() @IsString() @MaxLength(255)
  alVocationalSubjects?: string | null;

  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  studentsGrade9?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  studentsGrade10?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  studentsGrade11?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  studentsGrade12?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  studentsGrade13?: number | null;
}
export class UpdateSchoolDto extends PartialType(CreateSchoolDto) { }

export class VocationalCourseDto {
  @IsString() @IsNotEmpty() @MaxLength(255)
  name: string;

  @IsOptional()
  @IsIn(CANONICAL_LOOKUPS.filter((l) => l.category === 'vocational_stream').map((l) => l.code))
  vocationalStream?: string | null;

  @IsIn(['nvq', 'non_nvq'])
  qualification: string;

  @IsIn(['sinhala', 'tamil', 'english'])
  language: string;

  @IsOptional() @IsString() @MaxLength(100)
  duration?: string | null;

  @IsOptional() @IsISO8601({ strict: true })
  startDate?: string | null;

  @IsOptional() @IsISO8601({ strict: true })
  endDate?: string | null;
}

export class CreateInstituteDto extends WithExtraDto {
  @IsIn(SDA_INSTITUTE_TYPES as unknown as string[])
  instituteType: string;

  @IsString() @IsNotEmpty() @MaxLength(255)
  name: string;

  @IsOptional() @IsString() @MaxLength(100)
  tvecRegNo?: string | null;

  @IsIn(SDA_MEDIUMS as unknown as string[])
  medium: string;

  /** 2.6.2 — total drop-outs last year */
  @IsOptional() @IsInt() @Min(0) @Max(1000000) @Type(() => Number)
  dropoutsLastYear?: number | null;

  /** 2.6.1 — on update the whole list is replaced when supplied */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => VocationalCourseDto)
  courses?: VocationalCourseDto[];
}
export class UpdateInstituteDto extends PartialType(CreateInstituteDto) { }

// -----------------------------------------------------------------------------
// Monthly programme plan
// -----------------------------------------------------------------------------

export class PlanCellDto {
  @IsString() @MaxLength(10)
  programmeCode: string;

  @IsInt() @Min(1) @Max(12) @Type(() => Number)
  month: number;

  @IsInt() @Min(0) @Max(100000) @Type(() => Number)
  programmesCount: number;

  @IsOptional() @IsInt() @Min(0) @Max(10000000) @Type(() => Number)
  beneficiaries?: number | null;

  /** What the editor saw before changing this cell (0 / null for an empty cell). */
  @IsOptional() @IsInt() @Min(0) @Type(() => Number)
  previousCount?: number;

  @IsOptional() @IsInt() @Min(0) @Type(() => Number)
  previousBeneficiaries?: number | null;
}

export class SavePlanDto extends WithExtraDto {
  @IsInt() @Min(2020) @Max(2100) @Type(() => Number)
  year: number;

  /** Every cell supplied is upserted; a cell with count 0 and no target is removed. */
  @IsArray()
  @ArrayMaxSize(12 * 20)
  @ValidateNested({ each: true })
  @Type(() => PlanCellDto)
  cells: PlanCellDto[];
}

export class GetPlanDto {
  @IsOptional() @IsInt() @Min(2020) @Max(2100) @Type(() => Number)
  year?: number;
}

// -----------------------------------------------------------------------------
// Activities & upcoming programmes
// -----------------------------------------------------------------------------

export class ListEntriesDto {
  /** YYYY-MM */
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be YYYY-MM' })
  month?: string;
}

export class CreateEntryDto extends WithExtraDto {
  @IsISO8601({ strict: true })
  entryDate: string;

  @IsString() @IsNotEmpty() @MaxLength(10)
  programmeCode: string;

  /** activity: actual beneficiaries; upcoming: targeted beneficiaries */
  @IsOptional() @IsInt() @Min(0) @Max(10000000) @Type(() => Number)
  beneficiariesCount?: number | null;

  @IsOptional() @IsUUID()
  gnId?: string | null;

  @IsOptional() @IsUUID()
  schoolId?: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  placeText?: string | null;

  /** Description typed by the officer — mandatory for "Special Program" and "Other" */
  @IsOptional() @IsString() @MaxLength(255)
  activityText?: string | null;

  @IsOptional() @IsString() @MaxLength(2000)
  remarks?: string | null;
}

export class UpdateEntryDto extends PartialType(CreateEntryDto) { }

export class CreateUpcomingDto extends CreateEntryDto { }

export class UpdateUpcomingDto extends PartialType(CreateEntryDto) {
  @IsOptional()
  @IsIn(['planned', 'cancelled'])
  status?: 'planned' | 'cancelled';

  /** Mandatory when status is 'cancelled' */
  @IsOptional() @IsString() @MaxLength(2000)
  cancellationReason?: string | null;
}

// -----------------------------------------------------------------------------
// Report + super admin read-only views
// -----------------------------------------------------------------------------

export class SdaReportQueryDto {
  @IsOptional() @IsInt() @Min(2020) @Max(2100) @Type(() => Number)
  year?: number;

  @IsOptional() @IsInt() @Min(1) @Max(12) @Type(() => Number)
  month?: number;

  @IsOptional() @IsUUID()
  districtId?: string;

  @IsOptional() @IsUUID()
  dsId?: string;
}

export class SdaAdminOverviewQueryDto {
  @IsOptional() @IsUUID()
  districtId?: string;

  @IsOptional() @IsInt() @Min(2020) @Max(2100) @Type(() => Number)
  year?: number;
}

export class SdaAdminDsQueryDto {
  @IsUUID()
  dsId: string;

  @IsOptional() @IsInt() @Min(2020) @Max(2100) @Type(() => Number)
  year?: number;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be YYYY-MM' })
  month?: string;
}