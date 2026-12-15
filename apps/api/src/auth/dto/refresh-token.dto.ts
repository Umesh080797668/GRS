import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class RefreshTokenDto {
  @ApiProperty({
    description:
      'Refresh token (mobile). Web clients omit it: the HttpOnly cookie is used instead.',
    required: false,
  })
  @IsOptional()
  @IsNotEmpty()
  @IsString()
  refreshToken?: string;

  @ApiProperty({ description: 'Device ID', required: false })
  @IsOptional()
  @IsString()
  deviceId?: string;
}
