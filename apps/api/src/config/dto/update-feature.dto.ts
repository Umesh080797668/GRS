import {
  IsBoolean,
  IsIn,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class UpdateFeatureDto {
  @IsIn(['export', 'import', 'form'])
  flag!: 'export' | 'import' | 'form';

  /** Form version ID, required when flag is "form". */
  @ValidateIf((o: UpdateFeatureDto) => o.flag === 'form')
  @IsUUID()
  formId?: string;

  @IsBoolean()
  enabled!: boolean;

  @Transform(({ value }): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}
