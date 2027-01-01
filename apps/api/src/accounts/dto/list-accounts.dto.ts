import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { UserRole } from '../../common/scope/scope.types';

export class ListAccountsDto {
  @IsEnum(UserRole)
  @IsOptional()
  role?: UserRole;

  @IsUUID()
  @IsOptional()
  teamId?: string;

  @IsUUID()
  @IsOptional()
  gnId?: string;

  @IsBoolean()
  @IsOptional()
  @Transform(({ obj }) =>
    obj.isActive === 'true' ? true : obj.isActive === 'false' ? false : obj.isActive,
  )
  isActive?: boolean;

  @IsString()
  @IsOptional()
  search?: string;

  @IsUUID()
  @IsOptional()
  cursor?: string;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  limit?: number;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  take?: number = 50;
}
