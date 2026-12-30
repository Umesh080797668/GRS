import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class MfaVerifyDto {
  @ApiProperty({ description: 'Short-lived token returned by /login when MFA is required' })
  @IsString()
  @IsNotEmpty()
  mfaToken!: string;

  @ApiProperty({ required: false, description: '6-digit authenticator code' })
  @IsOptional()
  @Matches(/^\d{6}$/)
  code?: string;

  @ApiProperty({ required: false, description: 'One-time recovery code (xxxxx-xxxxx)' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  recoveryCode?: string;

  @IsOptional()
  @IsString()
  deviceId?: string;
}

export class MfaSetupStartDto {
  @IsString()
  @IsNotEmpty()
  mfaToken!: string;
}

export class MfaSetupConfirmDto extends MfaSetupStartDto {
  @Matches(/^\d{6}$/)
  code!: string;

  @IsOptional()
  @IsString()
  deviceId?: string;
}

export class MfaEnrollStartDto {
  @ApiProperty({ description: 'Current password, so an unlocked session alone cannot enrol an authenticator' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword!: string;
}

export class MfaCodeDto {
  @Matches(/^\d{6}$/)
  code!: string;
}

export class MfaReplaceStartDto extends MfaSetupStartDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  recoveryCode!: string;
}

export class MfaReplaceConfirmDto {
  @IsString()
  @IsNotEmpty()
  replaceToken!: string;

  @Matches(/^\d{6}$/)
  code!: string;

  @IsOptional()
  @IsString()
  deviceId?: string;
}
